// What the flash does to people in a Rolls photo (flash.js has the rest of
// the look). Nobody's painted or redrawn: this works out how much more light
// each part of them gets, and what colour of light to take off them, so every
// pore, hair and fold in the finished photo is the camera's own. Light from a flash:
// - is broad. It's only ever worked out over about half a face at a time, so it
//   can't leave a patch. Going finer than that is what makes skin look like make-up;
// - goes by the skin: usual skin comes out as light as it does in the look, but
//   dark skin stays dark, and people beside each other keep their own;
// - fills one-sided shade and calms patches of sun, though never all the way: a
//   flat photo keeps all its shape, a hard one less, as measured in the look;
// - is white: whatever colour the room threw on them goes, and their own stays;
// - hardly shows on black hair and black clothes, which stay black;
// - and shines back off skin and out of eyes (flashShine.js).
// If the phone's own flash lit them (`real`), it's done most of that already.

import { findFaces } from "./faces";
import { lightness, luma, luminance, toLab, toLinear } from "./filmColour";
import { blur, clamp, each, ease, near, nearAll, pick, rank } from "./filters";
import { litFrom } from "./flashCloth";
import { shineOn } from "./flashShine";
import { trace } from "./outline";
import { fitOutline } from "./outlineFit";
import { mixFor, pinkIn } from "./scene";

/**
 * How much more light skin needs: a multiplier. `skin` is how bright it is now,
 * `to` how light it should come out, and `whites` the brightest things people
 * have on: skin that's dark beside a white shirt is dark skin, not a dark photo.
 * The look never makes anybody darker, unless they're nearly white with light.
 */
export function lightFor(skin, whites, to = 66) {
  const want = luminance(to) / skin;
  if (want <= 1) return want ** (0.1 + 0.25 * ease(68, 82, lightness(skin)));
  const most = 1.2 / Math.max(whites, 0.05);
  return Math.max(want * (1 + (want / most) ** 4) ** -0.25, Math.min(want, luminance(36) / skin, 1.5 * most));
}

/**
 * The people in a photo, or null: `m` is how much of each pixel is a person, and
 * `s` bare skin; `hair`, `skin`, `rest` (clothes) and `head` are outline.js's
 * maps. `gold` is how golden each pixel is, which skin always is.
 */
export function peopleIn(who, { rgb, lin, Y, w, h }) {
  const n = w * h;
  const S = Math.max(w, h);
  const { hair, skin, rest, head, face, nobody } = trace(who, rgb, w, h);
  const m = each(n, (i) => clamp(hair[i] + skin[i] + rest[i]));
  if (m.reduce((a, b) => a + b, 0) < n * 0.0015) return null;
  addMissedSkin({ m, hair, skin, rest, nobody }, { lin, Y, w, h });
  fitOutline({ m, hair, skin, rest, head }, { lin, w, h });
  // Hair fades out in wisps, but a sleeve or an arm ends in a line.
  for (let i = 0; i < n; i++) {
    if (m[i] < 0.004 || m[i] > 0.996) continue;
    const firm = 1 - clamp((1.5 * hair[i]) / (hair[i] + skin[i] + rest[i] + 1e-3));
    const to = m[i] + (ease(0.2, 0.8, m[i]) - m[i]) * firm;
    for (const map of [hair, skin, rest]) map[i] = clamp((map[i] * to) / m[i]);
    m[i] = to;
  }
  const s = each(n, (i) => clamp(skin[i]) * m[i]);
  const gold = each(n, (i) => (lin[0][i] - lin[2][i]) / Y[i]);
  // Jeans or a grey sleeve can be taken for skin, but not on somebody whose skin is gold.
  const theirs = pick(gold, (i) => s[i] > 0.6);
  const usual = theirs.length > 60 ? rank(theirs, 0.5) : 0;
  // (If even faces are partly blue, though, it's a sign's light on them, not jeans.)
  const onFaces = pick(gold, (i) => s[i] > 0.6 && head[i] > 0.5);
  const sure = usual > 0.6 && onFaces.length > 60 ? ease(0.1, 0.4, rank(onFaces, 0.1) / usual) : 1;
  if (usual > 0.6 && sure > 0) {
    const [close, wider] = [0.008, 0.03].map((k) => near(gold, each(n, (i) => s[i] + 1e-3), w, h, S * k));
    const here = close.map((v, i) => Math.max(v, 0.8 * wider[i])); // (a patch of pale light on an arm isn't a sleeve)
    const byFace = blur(face, w, h, S * 0.02);
    for (let i = 0; i < n; i++) {
      const cloth = sure * skin[i] * (1 - Math.max(ease(0.32, 0.58, here[i] / usual), ease(0.05, 0.3, byFace[i]), ease(0.4, 0.65, Y[i]))); // (skin that's nearly white with light has lost its gold too)
      skin[i] -= cloth;
      rest[i] += cloth;
      s[i] = clamp(skin[i]) * m[i];
    }
  }
  // A tulip in somebody's hands can be taken for hair, or for skin: but it's far
  // redder than either, and a leaf's green. Then a lock of fair hair lying on a
  // dress can be taken for the dress, but it's the colour of the rest of their hair.
  const red = each(n, (i) => (lin[0][i] - lin[1][i]) / Y[i]);
  const local = (f, weight) => near(f, each(n, (i) => weight[i] + 1e-3), w, h, S * 0.004);
  const blush = rank(pick(red, (i) => s[i] > 0.6 && head[i] > 0.5), 0.5) || 1;
  const [redHair, redSkin] = [local(red, hair), local(red, skin)];
  const greenness = each(n, (i) => (lin[1][i] - Math.max(lin[0][i], lin[2][i])) / Y[i]);
  const green = local(greenness, hair);
  // (In a greenish light, or in the dark, hair's a little green too.)
  const usualGreen = Math.max(0, rank(pick(greenness, (i) => hair[i] * m[i] > 0.7), 0.6) || 0);
  for (let i = 0; i < n; i++) {
    if (m[i] < 0.01) continue;
    const [notHair, notSkin] = [hair[i] * Math.max(ease(1.5, 2.1, redHair[i]), ease(0.06, 0.16, green[i] - usualGreen) * ease(0.006, 0.02, Y[i])), skin[i] * (1 - ease(0.05, 0.3, head[i])) * ease(2.6, 3.4, redSkin[i] / Math.max(blush, 0.6))];
    hair[i] -= notHair;
    skin[i] -= notSkin;
    rest[i] += notHair + notSkin;
  }
  // Grass showing between things they hold, or a bunch of leaves, goes with the rest of the green behind them.
  const behind = pick(greenness, (i) => m[i] < 0.03);
  const leafy = behind.length > n * 0.05 ? ease(0.08, 0.2, behind.filter((v) => v > 0.06).length / behind.length) : 0;
  if (leafy > 0) {
    const here = local(greenness, rest);
    for (let i = 0; i < n; i++) {
      const leaf = leafy * ease(0.05, 0.14, here[i]) * clamp(rest[i] / (hair[i] + skin[i] + rest[i] + 1e-3));
      if (leaf < 0.01) continue;
      for (const map of [m, hair, skin, rest]) map[i] *= 1 - leaf;
    }
  }
  // Nor is a strip of red curtain right beside them part of what they're wearing: it's just the colour the curtain is.
  const curtain = each(n, (i) => 1 - ease(0.01, 0.1, m[i]) + 1e-5);
  const under = blur(curtain, w, h, S * 0.02);
  const wall = rgb.map((f) => near(f, curtain, w, h, S * 0.02, under));
  for (let i = 0; i < n; i++) {
    if (rest[i] * m[i] < 0.02 || under[i] < 0.04) continue;
    const it = wall.map((f) => f[i]);
    const off = Math.max(...it.map((v, c) => Math.abs(rgb[c][i] - v)));
    const strip = ease(0.04, 0.15, under[i]) * ease(0.15, 0.3, Math.max(...it) - Math.min(...it)) * (1 - ease(0.05, 0.12, off)) * clamp((1.2 * rest[i]) / (hair[i] + skin[i] + rest[i] + 1e-3));
    if (strip > 0.01) for (const map of [m, hair, skin, rest]) map[i] *= 1 - strip;
  }
  // Where somebody's hair thins out over something plain, like a lawn, most of what's there is the lawn, and it's printed as the lawn is: lit like
  // hair, it'd be a pale rim round them. (Black curls have their own way, in flash.js.)
  const deepIn = each(n, (i) => hair[i] * m[i] * (1 - ease(0.01, 0.12, under[i])) + 1e-5);
  const strands = rgb.map((f) => near(f, deepIn, w, h, S * 0.03));
  const uneven = near(each(n, (i) => Math.hypot(...[0, 1, 2].map((c) => rgb[c][i] - wall[c][i]))), curtain, w, h, S * 0.02, under);
  const colourOf = (r, g, b) => toLab(toLinear(r), toLinear(g), toLinear(b));
  for (let i = 0; i < n; i++) {
    if (hair[i] * m[i] < 0.02 || under[i] < 0.004) continue;
    // (It goes by colour alone, as light and dark strands are both hair, and only where the two are plainly different colours.)
    const [it, its, hers] = [rgb, wall, strands].map((f) => colourOf(f[0][i], f[1][i], f[2][i]));
    const [da, db] = [hers[1] - its[1], hers[2] - its[2]];
    const apart = Math.hypot(da, db) + 1e-3;
    const along = ((it[1] - its[1]) * da + (it[2] - its[2]) * db) / apart ** 2;
    const off = Math.abs((it[1] - its[1]) * db - (it[2] - its[2]) * da) / apart ** 2;
    const thin = (1 - ease(0.2, 0.65, along)) * (1 - ease(0.35, 0.8, off)) * ease(17, 27, apart) * (1 - ease(12, 28, Math.abs(it[0] - its[0]))) * (1 - ease(0.08, 0.17, uneven[i]))
      * ease(0.004, 0.05, under[i]) * ease(20, 32, hers[0]) * clamp((1.2 * hair[i]) / (hair[i] + skin[i] + rest[i] + 1e-3));
    if (thin > 0.01) for (const map of [m, hair, skin, rest]) map[i] *= 1 - thin;
  }
  const locks = pick(gold, (i) => hair[i] * m[i] > 0.7);
  const fair = locks.length > 200 ? rank(locks, 0.5) : 0;
  if (fair > 0.55) {
    const usualRed = rank(pick(red, (i) => hair[i] * m[i] > 0.7), 0.5);
    const [goldHere, redHere] = [gold, red].map((f) => local(f, rest));
    const byHair = blur(each(n, (i) => hair[i] * m[i]), w, h, S * 0.035);
    for (let i = 0; i < n; i++) {
      if (rest[i] * m[i] < 0.02) continue;
      const like = ease(0.62, 0.85, goldHere[i] / fair) * (1 - ease(1.3, 1.6, goldHere[i] / fair)) * (1 - ease(0.25, 0.5, Math.abs(redHere[i] - usualRed))) * ease(0.04, 0.2, byHair[i]);
      hair[i] += rest[i] * like;
      rest[i] -= rest[i] * like;
    }
  }
  for (let i = 0; i < n; i++) s[i] = clamp(skin[i]) * m[i];
  return { m, s, hair, skin, rest, head, gold };
}

// The shaded side of a hand round a glass, a fingertip or the edge of an arm can
// be missed. It's skin if it's right beside skin, and a colour that's common on
// theirs and rare behind them. Not by much, or a tan wall would be skin too.
const [BINS, SPAN] = [20, [[-1, 3], [-1.8, 3.2], [-5.5, 5.5]]];
function addMissedSkin({ m, hair, skin, rest, nobody }, { lin, Y, w, h }) {
  const n = w * h;
  const S = Math.max(w, h);
  const bin = (v, [from, wide]) => clamp(Math.floor(((v - from) / wide) * BINS), 0, BINS - 1);
  const key = each(n, (i) => {
    const [r, g, b, y] = [lin[0][i], lin[1][i], lin[2][i], Y[i]].map((v) => Math.log(v + 0.004));
    return (bin(r - g, SPAN[0]) * BINS + bin(b - g, SPAN[1])) * BINS + bin(y, SPAN[2]);
  });
  const common = (weight) => {
    let counts = new Float32Array(BINS ** 3);
    let all = 1;
    for (let i = 0; i < n; i++) { const v = weight(i); counts[key[i]] += v; all += v; }
    for (const step of [BINS ** 2, BINS, 1, BINS ** 2, BINS, 1]) counts = counts.map((v, q) => { const at = Math.floor(q / step) % BINS; return 0.5 * v + 0.25 * (at ? counts[q - step] : v) + 0.25 * (at < BINS - 1 ? counts[q + step] : v); });
    return counts.map((v) => v / all + 2e-6);
  };
  const besideSkin = blur(each(n, (i) => (skin[i] * m[i] > 0.8 ? 1 : 0)), w, h, S * 0.02);
  const besideThem = blur(each(n, (i) => (m[i] > 0.5 ? 1 : 0)), w, h, S * 0.08);
  const [onSkin, behind] = [common((i) => (skin[i] * m[i] > 0.9 ? 0.15 + besideSkin[i] : 0)), common((i) => (m[i] < 0.02 ? 0.05 + besideThem[i] : 0))];
  const odds = blur(each(n, (i) => Math.log(onSkin[key[i]] / behind[key[i]])), w, h, S * 0.002);
  for (let i = 0; i < n; i++) {
    if (m[i] > 0.6 || besideSkin[i] < 0.04) continue;
    const add = ease(1.2, 2.6, odds[i]) * ease(0.04, 0.16, besideSkin[i]) * (1 - m[i]) * (1 - ease(0.8, 0.97, nobody[i])); // (not if it's sure nobody's there: a stranger's cheek)
    for (const map of [hair, rest]) map[i] *= 1 - add;
    skin[i] += add * (1 - skin[i]);
    m[i] += add;
  }
}

// How spread out values are, not counting the odd extreme one.
const spreadOf = (values) => (values.length < 40 ? 0 : (rank(values, 0.9) - rank(values, 0.1)) / 2.56);
// What the look's own skin is, once only broad light and colour are looked at: how much redder and how much less blue than it's bright (logs).
const NATURAL = [0.64, -0.7];
// How wide light and colour vary across somebody in the look: a flat photo gets more shape, a hard one less.
const VARIES = [0.3, 0.1, 0.24];

/**
 * The light for people, or null if there's no skin to go by, as maps the size of `photo`. Skin, hair and clothes
 * each have three for its colour, `cast` (red, green, blue), one for how much of it, `more`, and one for how light they
 * were round about, `about`; `gloss`, `fair` and `golden` are how much of a pixel shines, or is fair or golden hair.
 * `rich` is how red and how yellow their skin is, and is to be, `deep` how brown, and `push` how much more light they get
 * (a log). It's all in broad, soft maps, as a real light's is, so every beard and freckle stays the camera's own.
 */
export function lightPeople({ m, s, hair, skin, rest, head, gold }, photo, { scene, real }) {
  const { w, h, lin, lg } = photo;
  const { day } = scene;
  const n = w * h;
  const S = Math.max(w, h);
  const face = pick(lg, (i) => s[i] > 0.6 && head[i] > 0.5);
  const bare = pick(lg, (i) => s[i] > 0.6);
  const byFace = face.length > 60 && face.length > Math.min((0.045 * S) ** 2, bare.length * 0.2);
  if (!byFace && bare.length <= 60) return null;
  const on = byFace ? (i) => s[i] > 0.6 && head[i] > 0.5 : (i) => s[i] > 0.6;
  const middle = rank(byFace ? face : bare, 0.5);
  const was = lightness(Math.exp(middle));
  const faces = findFaces({ light: lg, face: each(n, (i) => (head[i] > 0.5 ? clamp(skin[i]) * m[i] : 0)) }, w, h);
  const gap = Math.max(0, ...faces.map((f) => (f.seen || f.sure > 0.45 ? f.d : 0))) || Math.sqrt(face.length > 60 ? face.length : 900) * 0.45;
  const wide = clamp(gap / 3, S * 0.006, S * 0.06);
  const mix = mixFor(scene, was);

  // Skin's own light and colour, broadly. Brows, eyes, beards and shine don't count: they'd be taken for shade, or for light.
  const colour = [0, 2].map((c) => each(n, (i) => Math.log(Math.max(lin[c][i], 4e-4)) - lg[i]));
  const reach = gap * 0.6;
  const skins = s.map((v) => v + 1e-4);
  const first = near(lg, skins, w, h, reach);
  const plainly = each(n, (i) => s[i] * ease(-1.1, -0.45, lg[i] - first[i]) * (1 - 0.8 * ease(0.5, 0.9, lg[i] - first[i])) + 1e-4);
  const broad = nearAll([lg, ...colour], plainly, w, h, reach);
  // Each of them has skin of their own, lighter or darker than the next person's.
  const whose = new Int8Array(n).fill(-1);
  if (faces.length) for (let i = 0; i < n; i++) {
    if (m[i] < 0.02) continue;
    let far = Infinity;
    faces.forEach((f, k) => { if (f.sure < 0.15 && !f.seen) return; const d = Math.hypot((i % w) - f.x, ((i / w) | 0) - f.y - 0.6 * f.d) / f.d; if (d < far) { far = d; whose[i] = k; } });
  }
  const theirs = [lg, ...colour].map((f) => {
    const all = rank(pick(f, on), 0.5);
    const each1 = faces.map((_, k) => { const v = pick(f, (i) => whose[i] === k && plainly[i] > 0.5 && head[i] > 0.5); return v.length > 40 ? rank(v, 0.5) : all; });
    return each(n, (i) => (whose[i] < 0 ? all : each1[whose[i]]));
  });
  const own = near(theirs[0], each(n, (i) => m[i] + 1e-4), w, h, reach);

  // How light they should come out.
  const worn = pick(lg, (i) => m[i] > 0.9 && s[i] < 0.3);
  const whites = Math.min(1, Math.exp(worn.length > 60 ? Math.max(rank(worn, 0.92), middle) : middle + 0.45));
  const locks = pick(lg, (i) => hair[i] * m[i] > 0.6);
  const hairs = each(n, (i) => hair[i] * m[i] + 5e-4);
  const hairLight = near(lg, hairs, w, h, S * 0.02);
  // How dark hair is, and how golden, goes by the skin beside it, or by the rest of theirs if none's near: under a blue sky, neither looks golden.
  const besideSkin = blur(s, w, h, S * 0.05);
  const [skinLight, skinRed, skinBlue] = nearAll([lg, ...colour], s.map((v) => v + 1e-6), w, h, S * 0.05).map((f, c) => each(n, (i) => theirs[c][i] + (f[i] - theirs[c][i]) * ease(0.01, 0.08, besideSkin[i])));
  // It's a whole head's that counts, most where it's darkest: a beige wall shows through the edge of black curls, and blonde hair's golden in its shade too.
  const inHair = each(n, (i) => (hair[i] * ease(0.8, 0.98, m[i]) * ease(0.9, 1, hair[i] / (hair[i] + skin[i] + rest[i] + 1e-3)) + 2e-4 * hairs[i] + 1e-6) / (0.02 + photo.Y[i]));
  const [hairRed, hairBlue] = nearAll(colour, inHair, w, h, Math.max(S * 0.02, gap * 0.8));
  const GOLD = Math.exp(NATURAL[0]) - Math.exp(NATURAL[1]);
  const goldIs = each(n, (i) => (Math.exp(NATURAL[0] + hairRed[i] - skinRed[i]) - Math.exp(NATURAL[1] + hairBlue[i] - skinBlue[i])) / GOLD);
  const golden1 = each(n, (i) => ease(0.36, 0.56, goldIs[i] + 0.12 * clamp(hairLight[i] - skinLight[i], -1, 1)));
  const fairHere = each(n, (i) => ease(-2, -0.7, hairLight[i] - skinLight[i]) * golden1[i]);
  // Dark roots on somebody blonde are brown, not black, however grey the sky makes them: it goes by the rest of their hair.
  const shares = new Map();
  for (let i = 0; i < n; i++) { const v = hair[i] * m[i]; if (v < 0.5) continue; const at = shares.get(whose[i]) || [0, 0]; at[0] += v * golden1[i]; at[1] += v; shares.set(whose[i], at); }
  const mostly = (i) => { const at = shares.get(whose[i]); return at ? ease(0.22, 0.45, at[0] / at[1]) : 0; };
  const blonde = locks.length > 60 ? pick(fairHere, (i) => hair[i] * m[i] > 0.6).reduce((a, b) => a + b, 0) / locks.length : 0.4;
  const deep = (1 - blonde) * (0.55 + 0.45 * ease(1.35, 1.9, rank(pick(gold, (i) => s[i] > 0.6), 0.5)));
  const light = lightness(Math.exp(middle) * clamp(lightFor(Math.exp(middle), whites, 62 - 2 * day - 11 * deep - 9 * mix.nightOut + 2 * mix.intoSun), 0.5, 11));
  const push = Math.log(luminance(light)) - middle;

  const off = each(n, (i) => broad[0][i] - own[i]);
  const usual = colour.map((_, c) => rank(pick(broad[c + 1], on), 0.5));
  const spread = [spreadOf(pick(off, (i) => s[i] > 0.6)), ...usual.map((_, c) => spreadOf(pick(broad[c + 1], (i) => s[i] > 0.6)))];
  const keep = VARIES.map((v, c) => clamp(v / Math.max(spread[c], 0.01), c ? 0.3 : 0.4, [0.78, 0.4, 0.5][c]));
  // The light's own colour comes off, and leaves the skin's: a little yellow of a lamp is left, and all of a blue sky or a stage light goes.
  // (Olive and brown skin is less red and more golden than fair skin, whatever the light's like.)
  const about1 = NATURAL.map((v, c) => v + deep * (c ? -0.08 : -0.12));
  // (So a lamp's yellow can stay, and what goes is a blue sky's, a stage light's, or green or red.)
  const natural = usual.map((v, c) => about1[c] + (c ? clamp(v - about1[c], -0.45, 0.06) : clamp(v - about1[c], -0.06, 0.26)));
  // (Brown skin's at its richest by warm lamps. Against a plain wall or a sky, as rich as that looks like fake tan.)
  const warm = mix.nightOut;
  const wanted = [Math.max(0.78 + (0.1 * warm - 0.037) * deep, 0.93 * natural[0] + 0.028), -1.13 - (0.16 + 0.17 * warm) * deep];
  // Shade smaller than that, in an eye socket or beside a nose, is only partly filled in. However dark it is it's still
  // skin's own colour, which a beard isn't. (Under a blue light there's no telling.)
  const golden = usual[0] - usual[1];
  const close = near(lg, each(n, (i) => Math.max(plainly[i], golden > 0.7 ? 0.9 * s[i] * ease(0.62, 0.85, (colour[0][i] - colour[1][i]) / golden) : 0)), w, h, gap * 0.18);
  const lift = each(n, (i) => {
    const to = push - 0.35 * (own[i] - middle);
    return real ? 0.5 * to : to - (1 - keep[0]) * off[i] + 0.8 * clamp(broad[0][i] - close[i], 0, 1.6);
  });
  const cast = usual.map((v, c) => each(n, (i) => natural[c] - v - (1 - keep[c + 1]) * (broad[c + 1][i] - v)));

  // Hair and clothes take the same light, as far as it shows on them.
  // The skin beside them says what the light on them is; further from any, all of it does.
  const [close1, far1] = [0.05, 0.2].map((k) => ({ r: S * k, under: blur(s, w, h, S * k) }));
  const over = (map) => {
    const all1 = rank(pick(map, (i) => s[i] > 0.6), 0.5);
    const [a1, b1] = [close1, far1].map(({ r, under }) => { const top = blur(each(n, (i) => s[i] * (map[i] - all1)), w, h, r); return top.map((v, i) => v / Math.max(under[i], 1e-3)); });
    return each(n, (i) => { const wide1 = b1[i] * ease(0.002, 0.03, far1.under[i]); return all1 + wide1 + (a1[i] - wide1) * ease(0.02, 0.2, close1.under[i]); });
  };
  const [liftOver, redOver, blueOver] = [lift, ...cast].map(over);
  const soft2 = mix.dusk + mix.shade + mix.field + mix.clearDay;
  const cloth = each(n, (i) => rest[i] * m[i]);
  const clothes = cloth.map((v) => v + 5e-4);
  const clothLight = near(lg, clothes, w, h, Math.max(gap * 0.35, S * 0.012));
  const clothTint = nearAll(colour, each(n, (i) => clothes[i] * Math.min(photo.Y[i], 0.3)), w, h, S * 0.02);
  const ambient = clamp(1.15 * Math.exp(-Math.max(push, 0)), 0.2, 1);
  const hairMiddle = locks.length > 60 ? rank(locks, 0.5) : middle;
  const hairOwns = faces.map((_, k) => { const v = pick(lg, (i) => whose[i] === k && hair[i] * m[i] > 0.6); return v.length > 60 ? rank(v, 0.5) : hairMiddle; });
  const [hairBroad, hairOwn] = nearAll([lg, each(n, (i) => (whose[i] < 0 ? hairMiddle : hairOwns[whose[i]]))], hairs, w, h, reach);
  const onHair = each(n, (i) => {
    // (In the murk everything's nearly as dark as black hair is, but fair hair's still golden.)
    const dull = 1 - golden1[i];
    const dark = 1 - ease(-2.2 + 1.2 * dull, -0.8 + dull, hairLight[i] - skinLight[i]);
    if (liftOver[i] <= 0) return liftOver[i];
    // (Black hair gives next to none of it back, so it stays black. And by day a flash is only some of the light, unless it's nearly dark.)
    const up = liftOver[i] * (0.8 - 0.85 * soft2 * (1 - ease(0.7, 1.6, push)) - 0.3 * dark * (1 - 0.95 * soft2));
    const dimmer = up - dark * Math.max(0, up - Math.max(0.15, -4.2 - hairLight[i]));
    // Where the flash is most of the light it lights all of it alike, whichever side the sun was on.
    return Math.max(Math.min(dimmer, 0.1), dimmer - (1 - dark) * (1 - ambient) * clamp(hairBroad[i] - hairOwn[i], -1.6, 1.6));
  });
  // A flash lights all of a hoodie, not just the shoulders the lamps were on. So cloth is evened up to how light its
  // best-lit part is, which gets as much more light as the skin nearest that does.
  const even = real ? null : litFrom(cloth, photo);
  const fromThere = (f) => (even ? near(each(n, (i) => f[even.from[i] < 0 ? i : even.from[i]]), clothes, w, h, S * 0.02) : f);
  const [liftThere, lightThere, skinThere] = [liftOver, clothLight, own].map(fromThere);
  const tintThere = clothTint.map(fromThere);
  // (Sunglasses, a strap or an earring hardly change: there's no more light in a flash for them than for the skin or hair they're on.)
  const small = blur(cloth, w, h, S * 0.035).map((v) => 1 - ease(0.2, 0.5, v));
  const evened = each(n, (i) => {
    if (!even) return 0;
    // (Black in the light and grey in deep shade look just alike. So it's only believed of cloth that still has a colour of its own down there, or
    // that's the same colour as its best-lit part, where there's light enough to see it isn't black.)
    const own1 = Math.abs(clothTint[0][i] + 0.7 * redOver[i]) + Math.abs(clothTint[1][i] + 0.7 * blueOver[i]);
    const apart = Math.abs(clothTint[0][i] - tintThere[0][i]) + Math.abs(clothTint[1][i] - tintThere[1][i]);
    const sure = Math.max(ease(0.5, 0.9, own1), ease(-1.7, -0.6, lightThere[i] - skinThere[i]) * (1 - ease(0.28, 0.55, apart)));
    return -even.short[i] * (0.12 + 0.62 * sure) * (1 - ease(0.1, 0.6, day)) * (1 - small[i]) * ease(-5.3, -3.5, clothLight[i]); // (by day there's light enough everywhere, and in the murk there's nothing left to light)
  });
  const onCloth = each(n, (i) => {
    const now = clothLight[i] + evened[i];
    const black = 1 - ease(-3, -1.3, now - own[i]); // it gives next to none of it back
    const lighter = 1 / (1 + Math.exp((now - middle - 0.4 - 0.5 * day) / 0.3)); // a white shirt's exposed for already
    return Math.min(liftThere[i] * (liftThere[i] > 0 ? (0.85 - 0.6 * black) * lighter * (1 - 0.7 * small[i]) : 0.5) + evened[i], 2.5);
  });
  const around = near(lg, each(n, (i) => plainly[i] + 1e-3 * skins[i]), w, h, gap * 0.45);
  const { gloss, glow, cheeks, facing } = shineOn({ s, head, hair: each(n, (i) => hair[i] * m[i]), m, faces }, photo, near(lg, skins, w, h, gap * 0.45), wide);
  const onFace = blur(each(n, (i) => (head[i] > 0.5 ? s[i] : 0)), w, h, gap * 0.25).map((v) => ease(0.12, 0.4, v));
  const away = each(n, (i) => (real ? 0 : 0.7 * Math.log(clamp(facing[i], 0.25, 1)) * (1 - 0.75 * onFace[i])));
  // The light's colour comes off everything it's on: red, green and blue, each by so much.
  const seenAs = [1, 2].map((c) => over(broad[c]));
  const green = (r, b) => Math.max(0.05, (1 - 0.2126 * Math.exp(r) - 0.0722 * Math.exp(b)) / 0.7152);
  const three = (red, blue) => [red.map((v) => Math.exp(v)), each(n, (i) => green(seenAs[0][i] + red[i], seenAs[1][i] + blue[i]) / green(seenAs[0][i], seenAs[1][i])), blue.map((v) => Math.exp(v))];
  // (Skin that's a little pink or pale may only be pink or pale: a white shirt beside it is white. So clothes and hair only change
  // where the light's plainly coloured.)
  const plainlyLit = each(n, (i) => ease(0.22, 0.65, Math.max(Math.abs(blueOver[i]), 2 * Math.abs(redOver[i]) - 0.2)));
  const byLight = three(redOver, blueOver);
  const onOthers = three(...[redOver, blueOver].map((f) => f.map((v, i) => v * plainlyLit[i])));
  const [lamps, sky] = [Math.max(0, about1[1] - natural[1]), day * ease(0.1, 0.4, usual[1] - about1[1])]; // how yellow the light on them was, and how much of it a blue sky's
  // Where a patch still isn't the colour it could be, it's moved to one that is: `here` is the colour close by, before, and `to(i, red, blue)` what it's to be after.
  const thenTo = (gains, here, to) => {
    const out = gains.map(() => new Float32Array(n));
    for (let i = 0; i < n; i++) {
      const g = green(here[0][i], here[1][i]);
      const [r1, g1, b1] = [Math.exp(here[0][i]) * gains[0][i], g * gains[1][i], Math.exp(here[1][i]) * gains[2][i]];
      const y = Math.max(luma(r1, g1, b1), 1e-4);
      const [red, blue] = [Math.log(r1 / y), Math.log(b1 / y)];
      const [red1, blue1] = to(i, red, blue);
      out[0][i] = gains[0][i] * Math.exp(red1 - red);
      out[1][i] = (gains[1][i] * green(red1, blue1)) / green(red, blue);
      out[2][i] = gains[2][i] * Math.exp(blue1 - blue);
    }
    return out;
  };
  // Cheeks and a nose flush, most on fair skin.
  const pink = (0.15 + 0.85 * blonde) * pinkIn(mix) * 0.12;
  // No skin's blue or green, so where a patch of it still is, like a forehead under a party light, that's the light too: it goes as well.
  // And a cheek with the sun on it never had any blue to lose, so there none of that's put back.
  const onSkins = thenTo(byLight, nearAll(colour, skins, w, h, gap * 0.16), (i, red, blue) => {
    if (real) return [red, blue];
    const [p, q] = [red - natural[0], blue - natural[1]];
    const sunny = 0.85 * ease(0.15, 0.45, -q);
    return [red + clamp(-p - 0.08, 0, 1.5) - sunny * Math.max(0, p - 0.03) + pink * cheeks[i], blue + sunny * Math.max(0, -q - 0.08) - clamp(q - 0.08, 0, 1.5)];
  });
  // Nor is anybody's hair blue or green of its own once a plainly coloured light's gone. It's brown, or black if it's far darker than their skin.
  const onHairs = thenTo(onOthers, nearAll(colour, hairs, w, h, Math.max(gap * 0.2, S * 0.006)), (i, red, blue) => {
    // (In plain light it only loses the sky's bit of blue: grey hair stays grey, and hair dyed blue stays blue.)
    const brown = ease(-3, -1.2, hairLight[i] - skinLight[i]) * ease(0.25, 0.6, plainlyLit[i]);
    const much = Math.max(0.85 * ease(0.25, 0.7, plainlyLit[i]), real ? 0 : 0.4 * (1 - ease(0.3, 0.6, Math.max(blue, -1.5 * red))));
    return [red + much * Math.max(0, 0.07 + 0.26 * brown - red), blue + much * Math.min(0, -0.12 - 0.4 * brown - blue)];
  });
  // A flash is white, so white clothes lose a good part of the lamps' yellow, and in the shade of a blue sky, all its blue.
  const onClothes = thenTo(onOthers, nearAll(colour, clothes, w, h, Math.max(gap * 0.12, S * 0.005)), (i, red, blue) => {
    if (real) return [red, blue];
    const yellow = Math.min(0.6 * lamps, 0.8 * Math.max(0, -blue));
    const white = 0.9 * sky * ease(-0.2, 0.5, clothLight[i] - own[i]) * ease(0, 0.15, blue) * (1 - ease(0.6, 1, blue)) * (1 - ease(0.05, 0.2, red));
    // And black or grey ones, or dark glasses, lose the sky they mirror. (Jeans are a deeper blue than that.)
    const dull = 0.85 * Math.max(sky, day * small[i]) * (1 - ease(-1.4, -0.5, clothLight[i] - own[i])) * ease(0.03, 0.15, blue) * (1 - ease(0.9, 1.4, blue));
    const less = (1 - white) * (1 - dull);
    return [(red - Math.min(0.5 * yellow, 0.8 * Math.max(0, red))) * less + 0.07 * dull, (blue + yellow) * less - 0.07 * dull];
  });
  // How much of each pixel is fair hair, and how much golden or brown, however dark: black hair keeps its own colour.
  const hairShare = each(n, (i) => clamp(hair[i] / (skin[i] + hair[i] + rest[i] + 1e-3)));
  const hairIs = { fair: hairShare.map((v, i) => v * fairHere[i]), golden: hairShare.map((v, i) => v * Math.max(golden1[i], mostly(i))) };
  // And how light each thing is round about: a flash adds light, so what's far brighter than that already hardly changes.
  const hairAbout = near(lg, hairs, w, h, gap * 0.5);
  // Hair in the look has about as much from its darkest to its brightest whatever it had before: dull hair gains shine, and hair in hard sun loses some.
  const from = [0.1, 0.9].map((q) => (locks.length > 200 ? lightness(Math.exp(rank(locks, q))) : 0));
  const livelier = locks.length > 200 ? clamp(34 / Math.max(from[1] - from[0], 8) - 1, -0.28, 0.3) : 0;
  return {
    mix, faces, push, was, to: light, blonde, deep, livelier, gold: golden, blueLit: ease(0.6, 0.9, usual[1] - about1[1]), rich: natural.map((v, c) => [v, v + (wanted[c] - v) * (real ? 0.75 : 1)]), ...hairIs,
    gloss: gloss.map((v, i) => v * (real ? 0 : (1.3 - 0.5 * deep) * (0.72 - 0.2 * deep + (0.28 + 0.2 * deep) * onFace[i]))), cast: [...onSkins, ...onHairs, ...onClothes],
    glow: glow.map((v) => v * (real ? 0 : 0.085 * (1 - 0.6 * deep))),
    around: around.map((v) => Math.exp(v)),
    more: [each(n, (i) => lift[i] + away[i]), onHair, onCloth].map((f) => f.map((v) => Math.exp(v))), about: [own, hairAbout, clothLight].map((f) => f.map((v) => Math.exp(v))),
  };
}
