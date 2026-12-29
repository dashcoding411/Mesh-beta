// What the flash does to people in a Rolls photo (lib/flash.js has the rest of
// the look). Nobody's painted or redrawn: this works out how much more light
// each part of them gets, broad and smooth, so every pore, hair and fold in the
// finished photo is the camera's own. Light from a flash:
// - goes by the skin: enough to bring faces to where a flash leaves them, but
//   dark skin stays dark, and people beside each other keep their own;
// - is even, so it fills one-sided shade and calms patches of sun, and it's
//   strongest on their faces;
// - is white: whatever colour the room threw on them mostly goes;
// - hardly shows on black hair and black clothes, which stay black;
// - leaves the room behind them darker, falling away from them gently, so
//   there's no line round anybody;
// - and draws out the shine that's really on their skin.
// If the phone's own flash lit them (`real`), it's done most of that already.

import { DEG, fromLab, hueOf, lightness, luma, luminance, toLab } from "./filmColour";
import { blur, clamp, each, ease, near, pick, rank } from "./filters";
import { shineOn } from "./flashShine";
import { trace } from "./outline";

/**
 * How much more light skin needs: a multiplier. `skin` is how bright it is now,
 * `to` how light it should come out, and `whites` the brightest things people
 * have on: skin that's dark beside a white shirt is dark skin, not a dark photo.
 */
export function lightFor(skin, whites, to = 66) {
  const want = luminance(to) / skin;
  if (want <= 1) return want ** 0.6;
  const most = 1.2 / Math.max(whites, 0.05);
  return Math.max(want * (1 + (want / most) ** 4) ** -0.25, Math.min(want, luminance(36) / skin, 1.5 * most));
}

// Settles the outline by colour. Right at it a pixel is part person, part wall:
// where its colour sits between theirs and the wall's beside it says how much.
function settle(m, maps, lin, w, h) {
  const n = w * h;
  const reach = Math.max(w, h) * 0.011;
  const seen = lin.map((f) => f.map(Math.cbrt)); // as eyes see brightness
  const beside = (weight) => { const under = blur(weight, w, h, reach); return { under, colour: seen.map((f) => near(f, weight, w, h, reach, under)) }; };
  const them = beside(each(n, (i) => ease(0.9, 0.99, m[i])));
  const wall = beside(each(n, (i) => 1 - ease(0.01, 0.12, m[i])));
  for (let i = 0; i < n; i++) {
    if (m[i] < 0.02 || m[i] > 0.995 || them.under[i] < 0.02 || wall.under[i] < 0.02) continue;
    let [along, apart] = [0, 0];
    for (let c = 0; c < 3; c++) {
      const d = them.colour[c][i] - wall.colour[c][i];
      along += (seen[c][i] - wall.colour[c][i]) * d;
      apart += d * d;
    }
    const is = clamp(along / Math.max(apart, 1e-4));
    const to = m[i] + (is - m[i]) * 0.75 * ease(0.06, 0.2, Math.sqrt(apart));
    for (const map of maps) map[i] = clamp((map[i] * to) / m[i]);
    m[i] = to;
  }
}

/**
 * The people in a photo, or null: `m` is how much of each pixel is a person, and
 * `s` bare skin; `hair`, `skin`, `rest` (clothes) and `head` are lib/outline.js's
 * maps. `gold` is how golden each pixel is, which skin always is.
 */
export function peopleIn(who, { rgb, lin, Y, w, h }) {
  const n = w * h;
  const S = Math.max(w, h);
  const { hair, skin, rest, head } = trace(who, rgb, w, h);
  const m = each(n, (i) => clamp(hair[i] + skin[i] + rest[i]));
  if (m.reduce((a, b) => a + b, 0) < n * 0.0015) return null;
  settle(m, [hair, skin, rest], lin, w, h);
  const s = each(n, (i) => clamp(skin[i]) * m[i]);
  const gold = each(n, (i) => (lin[0][i] - lin[2][i]) / Y[i]);
  // Jeans or a grey sleeve can be taken for skin, but not on somebody whose skin is gold.
  const theirs = pick(gold, (i) => s[i] > 0.6);
  const usual = theirs.length > 60 ? rank(theirs, 0.5) : 0;
  if (usual > 0.6) {
    const here = near(gold, each(n, (i) => s[i] + 1e-3), w, h, S * 0.008);
    const byHead = blur(head, w, h, S * 0.02);
    for (let i = 0; i < n; i++) {
      const cloth = skin[i] * (1 - Math.max(ease(0.32, 0.58, here[i] / usual), ease(0.05, 0.3, byHead[i])));
      skin[i] -= cloth;
      rest[i] += cloth;
      s[i] = clamp(skin[i]) * m[i];
    }
  }
  return { m, s, hair, skin, rest, head, gold };
}

// How much darker than it's meant to be each bit of cloth is, in logs: the
// brightest near it that's the same colour says how light it really is.
function shadeOnCloth(cloth, { lin, Y, lg, w, h }, wide) {
  const n = w * h;
  const S = Math.max(w, h);
  const tint = [0, 2].map((c) => each(n, (i) => clamp(lin[c][i] / Y[i], 0, 4)));
  const about = (weight, reach) => { const under = blur(weight, w, h, reach); return [lg, ...tint].map((f) => near(f, weight, w, h, reach, under)); };
  const is = about(cloth.map((v) => v + 1e-4), Math.max(wide * 0.8, S * 0.01));
  const lit = about(each(n, (i) => (cloth[i] + 1e-4) * Math.min(Y[i], 0.8) ** 1.5 + 1e-7), S * 0.075);
  return each(n, (i) => {
    const x = clamp(is[0][i] - lit[0][i], -3, 0);
    const same = 1 - ease(0.35, 0.9, Math.abs(is[1][i] - lit[1][i]) + Math.abs(is[2][i] - lit[2][i]));
    // Black beside white looks just like white in deep shade, so only cloth with
    // a colour to it gets the benefit of the doubt.
    const most = 0.35 + 1.3 * ease(0.2, 0.6, Math.abs(lit[1][i] - 1) + Math.abs(lit[2][i] - 1));
    return x * same * (1 - ease(most, 1.8 * most + 0.2, -x));
  });
}

/**
 * The light for each pixel, or null if there's no skin to go by. In logs, so
 * adding is brightening: `people` is how much more they get and `room`
 * everything else, `warm` the change to its red, green and blue on people, and
 * `shine` what to add where skin shines. `haze` is a veil over people with the
 * light behind them, which a flash would drown out, and `gloom` is 1 where the
 * flash is nearly all the light there is. `black` is the photo's own.
 */
export function lightPeople({ m, s, hair, skin, rest, head, gold }, photo, { day, real, black }) {
  const { w, h, lin, lg } = photo;
  const n = w * h;
  const S = Math.max(w, h);

  // What to go by: their faces, or any skin if that's all there is. (If hardly
  // any of the skin on show is a face, it may only be the shadow on one.)
  const face = pick(lg, (i) => s[i] > 0.6 && head[i] > 0.5);
  const bare = pick(lg, (i) => s[i] > 0.6);
  const faces = face.length > Math.max(60, bare.length * 0.2);
  if (!faces && bare.length <= 60) return null;
  const middle = rank(faces ? face : bare, 0.55);
  const was = lightness(Math.exp(middle));
  const wide = clamp(Math.sqrt(face.length > 60 ? face.length : 900) * 0.15, S * 0.008, S * 0.05); // about as far as an eye socket goes

  // How much light. Black hair with deep gold skin is a sign that skin isn't to come out pale.
  const worn = pick(lg, (i) => m[i] > 0.9 && s[i] < 0.3);
  const whites = Math.min(1, Math.exp(worn.length > 60 ? Math.max(rank(worn, 0.92), middle) : middle + 0.45));
  const strands = pick(lg, (i) => hair[i] * m[i] > 0.6);
  const fair = strands.length > 60 ? ease(-2.2, -0.6, rank(strands, 0.5) - middle) : 0.4;
  const deep = (1 - fair) * (0.55 + 0.45 * ease(1.35, 1.9, rank(pick(gold, (i) => s[i] > 0.6), 0.5)));
  const to = (real ? 67 : 66 - 6 * day) - 14 * deep;
  const gain = Math.log(clamp(lightFor(Math.exp(middle), whites, to), 0.7, 5.6 - 2.2 * ease(20, 34, was)));

  // What the room keeps of its own. A real flash has mostly seen to that, but a
  // phone opens a dark room up again, so that much goes back.
  const behind = pick(lg, (i) => m[i] < 0.05);
  const back = behind.length > n * 0.04 ? behind.reduce((a, b) => a + b, 0) / behind.length : middle - 1;
  const settled = (L) => Math.log(luminance(L));
  const gloom = (1 - day) * (1 - ease(34, 46, was)); // faces this dark mean the flash is nearly all the light there is, and the room goes dark
  const level = lightness(Math.exp(back));
  const byDay = settled(level - 13 * ease(36, 62, level)) - back; // a bright day goes down, a shady garden doesn't
  const wanted = real
    ? gain + (1 - day) * Math.min(0, settled(21) - Math.max(back + gain, settled(1)))
    : Math.min(Math.log(0.97), (1 - day) * Math.min(Math.log(0.85), settled(23 - 7 * gloom) - back) + day * byDay);
  const far = Math.max(wanted, gain - (real ? 1.1 : 2.1 + 0.8 * gloom), Math.log(0.4 - 0.22 * gloom));
  const beside = real ? gain : gain - 0.74 * (gain - far); // right behind them
  const about = blur(m, w, h, S * 0.07);
  const most = about.reduce((a, b) => Math.max(a, b), 0.05);
  const room = each(n, (i) => {
    const corner = 0.5 * (((i % w) * 2) / w - 1) ** 2 + 0.5 * ((((i / w) | 0) * 2) / h - 1) ** 2;
    const by = clamp((1.5 * about[i]) / most);
    return far + (beside - far) * by - (1 - day) * 0.2 * corner * (1 - by);
  });

  // How bright plain skin is round here. Something much darker on a head is an
  // eye, a brow or sunglasses, so it's left out; anywhere else it's skin in shade.
  const heads = each(n, (i) => head[i] * m[i]);
  const onHead = blur(heads, w, h, wide * 0.6);
  const fine = blur(lg, w, h, S * 0.0022);
  const broadly = near(lg, each(n, (i) => s[i] + 0.002 * m[i]), w, h, wide * 1.3);
  const plain = each(n, (i) => s[i] * (1 - 0.98 * (1 - ease(-1, -0.45, fine[i] - broadly[i])) * ease(0.05, 0.3, onHead[i])));
  const skins = each(n, (i) => plain[i] + 0.002 * m[i]);
  const around = near(lg, skins, w, h, wide);

  // And the light on it, on hair and on clothes.
  const part = real ? 0.22 : clamp(1 - 0.5 * Math.exp(-0.9 * gain), 0.4, 0.8); // how much of the light on them is now the flash's
  const evenly = (x) => Math.log((1 - part) * Math.exp(x) + part) - x; // what it adds to skin or cloth `x` darker than it should be
  const byHead = blur(heads, w, h, S * 0.16);
  const strongest = byHead.reduce((a, b) => Math.max(a, b), 1e-3);
  const hairs = each(n, (i) => hair[i] * m[i] + 5e-4);
  const [hairLight, hairGold] = [lg, gold].map((f) => near(f, hairs, w, h, S * 0.02));
  const [skinLight, skinGold] = [lg, gold].map((f) => near(f, skins, w, h, S * 0.05));
  const cloth = each(n, (i) => rest[i] * m[i]);
  const clothLight = near(lg, cloth.map((v) => v + 5e-4), w, h, S * 0.012);
  const folds = real ? null : shadeOnCloth(cloth, photo, wide);
  const [close1, broad1] = [0.4, 1.7].map((k) => near(lg, skins, w, h, wide * k));
  const form = each(n, (i) => close1[i] - broad1[i]); // the shape light gives an arm
  // (A photo a flash really lit has one exposure for everything, but for a little of that on skin.)
  const people = each(n, (i) => {
    if (m[i] < 0.003) return gain;
    const x = clamp(around[i] - middle, -2.2, 1.2);
    let onSkin = gain + evenly(x);
    let onHair = gain;
    let onCloth = gain;
    let less = 0;
    if (!real) {
      if (x > 0) onSkin = Math.min(onSkin, gain - 0.72 * x); // a patch of sun
      // Dark hair gives back little, fair hair a lot, and hair the sun's on already hardly needs it.
      const fairHere = ease(-2, -0.7, hairLight[i] - skinLight[i]) * ease(0.3, 0.7, hairGold[i] / Math.max(skinGold[i], 0.3));
      const lit = clamp(lg[i] - middle + 0.5, 0, 1.2) * (1 - fairHere);
      onHair = (gain > 0 ? gain * (0.4 + 0.5 * fairHere) : gain) * (1 - 0.8 * lit);
      const black = 1 - ease(-2.1, -1, clothLight[i] - middle);
      onCloth = gain * (0.9 - 0.85 * black) + 0.85 * evenly(folds[i]) * (1 - black) * (1 - ease(0.1, 0.5, onHead[i]));
      // Arms and shoulders keep their roundness, a little more of it than they had.
      onSkin += 0.6 * (1 - gloom) * clamp(form[i], -0.3, 0.3) * (1 - ease(0.05, 0.4, onHead[i]));
      less = (0.4 - 0.24 * clamp((1.4 * byHead[i]) / strongest)) * (1 - ease(0.15, 0.6, onHead[i])) * clamp(1.4 * gain); // further from their faces
    }
    return (onSkin * skin[i] + onHair * hair[i] + onCloth * rest[i]) / (skin[i] + hair[i] + rest[i] + 1e-4) - less;
  });

  // Its colour. Skin goes back to a hue skin has, and a patch of coloured light
  // on it to the colour of the skin round it.
  const warm = [0, 1, 2].map(() => new Float32Array(n));
  const reach = Math.max(wide * 1.6, S * 0.03);
  const under = blur(skins, w, h, reach);
  const local = lin.map((f) => near(f, skins, w, h, reach, under));
  const close = lin.map((f) => near(f, plain.map((v) => v + 1e-4), w, h, Math.max(1, wide * 0.4)));
  const goldOf = ([r, , b], y) => (r - b) / y;
  const clothes = cloth.map((v) => v + 5e-4);
  const onClothes = lin.map((f) => near(each(n, (i) => f[i] / photo.Y[i]), clothes, w, h, S * 0.006));
  for (let i = 0; i < n; i++) {
    if (m[i] < 0.003) continue;
    const [c, c1] = [local, close].map((fs) => fs.map((f) => f[i]));
    const [y, y1] = [c, c1].map((v) => Math.max(luma(...v), 1e-5));
    const [L, a, b] = toLab(...c.map((v) => Math.min(1, (v / y) * 0.24))); // as if it were all equally bright
    const C = Math.hypot(a, b);
    let hue = hueOf(a, b);
    if (hue < -110) hue += 360;
    const natural = C < 6 ? 50 : clamp(hue, 51 - 13 * fair, 58 - 8 * fair); // golden on dark-haired people, rosy on fair ones
    const kept = clamp(C, 22, 34);
    const rich = kept + (31 - kept) * ease(4, 40, natural - hue);
    const o = fromLab(L, rich * Math.cos(natural * DEG), rich * Math.sin(natural * DEG)).map((v) => clamp(v));
    const oy = Math.max(luma(...o), 1e-5);
    const share = (real ? 0.4 : 0.8 + 0.18 * ease(30, 80, natural - hue)) * ease(0.002, 0.04, under[i]) * (1 - 0.45 * rest[i]); // (all but gone if it was blue or purple)
    // (A shine is whiter than the skin round it too, but it's brighter.)
    const cold = (real ? 0.4 : 0.9) * ease(0.3, 0.9, 1 - goldOf(c1, y1) / Math.max(goldOf(c, y), 0.35)) * (1 - ease(0.15, 0.5, fine[i] - around[i])) * ease(0.3, 0.8, plain[i]);
    for (let j = 0; j < 3; j++) {
      warm[j][i] = share * Math.log(clamp(o[j] / oy / Math.max(c[j] / y, 0.02), 0.3, 2.6))
        + cold * Math.log(clamp(c[j] / y / Math.max(c1[j] / y1, 0.02), 0.3, 3));
    }
    // White clothes, or nearly, are white by a flash, not the lamps' yellow or the evening's blue.
    const [r, g, bl] = onClothes.map((f) => Math.max(f[i], 0.05));
    const spread = Math.max(r, g, bl) - Math.min(r, g, bl);
    const nearly = r > bl ? 1 - ease(0.55, 1.05, spread) : 1 - ease(0.25, 0.6, spread);
    const white = nearly * ease(-1.6, -0.5, clothLight[i] - middle) * clamp(rest[i]) * (real ? 0.5 : 0.85);
    if (white > 0.01) [r, g, bl].forEach((v, j) => { warm[j][i] += (-Math.log(v) - warm[j][i]) * white; });
  }

  // What really shines on their skin is brighter and whiter than what's round
  // it, and faces the camera. The more of it there is, the less it needs.
  const shine = new Float32Array(n);
  const over = each(n, (i) => fine[i] - around[i]);
  const seen = pick(over, (i) => s[i] > 0.7 && (face.length <= 60 || head[i] > 0.5));
  if (seen.length > 60) {
    const low = rank(seen, 0.84);
    const top = Math.max(rank(seen, 0.99), low + 0.12);
    const strong = 0.66 * (1 - 0.7 * ease(0.3, 0.8, top));
    const usual = near(gold, skins, w, h, wide);
    const facing = blur(s, w, h, wide * 0.7);
    for (let i = 0; i < n; i++) {
      if (s[i] <= 0.05) continue;
      const whiter = ease(-0.12, 0.22, 1 - gold[i] / Math.max(usual[i], 0.2));
      shine[i] = strong * s[i] * ease(low * 0.85, top, over[i]) ** 1.7 * whiter * ease(0.55, 0.92, facing[i]) * (0.3 + 0.7 * ease(0.1, 0.5, head[i]));
    }
  }

  const darkest = Math.exp(rank(pick(fine, (i) => m[i] > 0.9), 0.03));
  const haze = real ? 0 : clamp(darkest * 0.85 - black, 0, 0.012) * ease(Math.log(1.4), Math.log(2.8), gain);
  // And the flash's own reflection, which a real one has left there already.
  const { gloss, eyes } = real ? { gloss: new Float32Array(n), eyes: wide * 3 } : shineOn({ s, skin, head, m }, photo, around, wide);
  return { people, room, warm, shine, haze, gloom, gloss, eyes: eyes / S };
}
