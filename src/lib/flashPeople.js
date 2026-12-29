// What the flash does to people in a Rolls photo (lib/flash.js has the rest of
// the look). Nothing's drawn: it's all worked out from the camera's own pixels
// and where lib/outline.js traced hair, skin and clothes, the way light behaves:
// - how much: enough to bring skin to where a flash leaves it, judged against
//   the brightest things people are wearing, so dark skin stays dark, and two
//   people beside each other keep their own;
// - straight-on light is even: it fills one-sided shade and evens out patches of
//   sun, and falls away at the edges of a face or an arm and down the body;
// - it's white: whatever colour the room threw on them mostly goes;
// - skin gleams. What a face already has, its own soft lights and any real
//   shine, is drawn out to how a flash leaves it, with no hard edge anywhere;
// - dark hair and black clothes give little of it back, and stay dark.
// The numbers come from measuring before-and-after pairs of the look.

import { DEG, fromLab, hueOf, lightness, luma, luminance, nearHue, toLab } from "./filmColour";
import { blur, clamp, distance, each, ease, enlarge, guided, highest, levels, lowest, near, pick, rank, shrink, weave } from "./filters";

/**
 * How much light the flash adds to skin: a multiplier. `skin` is how bright the
 * middle of it is now and `whites` the brightest things people have on: a
 * white shirt that's nearly white already can't take much more, so skin
 * that's dark beside one is dark skin, not a dark photo.
 */
export function lightFor(skin, whites) {
  const L = lightness(skin);
  const want = luminance(L + (61 - L) * (L < 61 ? 0.78 : 0.25)) / skin;
  if (want <= 1) return want;
  const most = 0.92 / Math.max(whites, 0.05);
  return want * (1 + (want / most) ** 4) ** -0.25;
}

/**
 * Where the outline needs a second look, pixel by pixel. Right at it a pixel is
 * part person, part wall: a dark strand over a bright wall is nearly all wall,
 * fair hair over the night nearly all hair. So here are the colours each side
 * of the line, for `sharePerson` to work out how much is which.
 */
function outlineOf(m0, maps, small, w, h, w2, h2) {
  const S = Math.max(w, h);
  const S2 = Math.max(w2, h2);
  const n = w * h;
  const n2 = w2 * h2;
  const half = (m) => shrink(m, w, h, w2, h2);
  const inside = distance(each(n, (i) => (m0[i] > 0.95 ? 1 : 0)), w, h);
  const outside = distance(each(n, (i) => (m0[i] < 0.05 ? 1 : 0)), w, h);
  const I = half(each(n, (i) => (inside[i] > S * 0.002 ? 1 : 0)));
  const O = half(each(n, (i) => (outside[i] > S * 0.002 ? 1 : 0)));
  const mean = (weight, sigma) => { const k = blur(weight, w2, h2, sigma); return { k, c: small.map((f) => near(f, weight, w2, h2, sigma, k)) }; };
  const both = (weight) => {
    const [a, b] = [mean(weight, S2 * 0.0055), mean(weight, S2 * 0.026)];
    const t = each(n2, (i) => ease(0.01, 0.06, a.k[i]));
    return { wide: b, k: each(n2, (i) => Math.max(t[i], ease(0.004, 0.03, b.k[i]))), c: a.c.map((f, j) => each(n2, (i) => b.c[j][i] + (f[i] - b.c[j][i]) * t[i])) };
  };
  const F = both(I);
  const B = both(O);
  const di = distance(each(n, (i) => (m0[i] > 0.5 ? 1 : 0)), w, h);
  const dout = distance(each(n, (i) => (m0[i] > 0.5 ? 0 : 1)), w, h);
  const clear = enlarge(each(n2, (i) => {
    const [fy, by] = [F, B].map((s) => luma(s.c[0][i], s.c[1][i], s.c[2][i]));
    const apart = Math.hypot(F.c[0][i] - B.c[0][i], F.c[1][i] - B.c[1][i], F.c[2][i] - B.c[2][i]) / (Math.max(fy, by) + 0.01);
    return ease(0.22, 0.6, apart) * F.k[i] * B.k[i];
  }), w2, h2, w, h);
  const line = each(n, (i) => clear[i] * (m0[i] > 0.5 ? 1 - ease(0.0035, 0.0085, di[i] / S) : 1 - ease(0.0025, 0.006, dout[i] / S)));

  // Dark hair on something brighter: the wall seen through a gap between curls
  // isn't hair, and hair the outline missed still is.
  const [mh, hh, sh, dh, oh] = [m0, maps.hair, maps.skin, di, dout].map(half);
  const H = mean(each(n2, (i) => (hh[i] > 0.7 ? mh[i] : 0)), S2 * 0.026);
  const gap = new Float32Array(n2);
  const missed = new Float32Array(n2);
  for (let i = 0; i < n2; i++) {
    if (H.k[i] < 0.02 || B.wide.k[i] < 0.005) continue;
    const hy = luma(H.c[0][i], H.c[1][i], H.c[2][i]);
    const by = luma(B.wide.c[0][i], B.wide.c[1][i], B.wide.c[2][i]);
    const darker = ease(1.1, 1.9, Math.log((by + 0.004) / (hy + 0.004)));
    if (darker <= 0) continue;
    let [off, on, span] = [0, 0, 1e-8];
    for (let c = 0; c < 3; c++) { const d = H.c[c][i] - B.wide.c[c][i]; const e = small[c][i] - B.wide.c[c][i]; off += e * e; on += e * d; span += d * d; }
    if (mh[i] > 0.5) gap[i] = (1 - ease(0.35, 0.72, Math.sqrt(off / span))) * darker * ease(0.05, 0.2, H.k[i]) * ease(0.02, 0.08, B.wide.k[i]) * (1 - ease(0.024, 0.042, dh[i] / S)) * (1 - ease(0.2, 0.6, sh[i]));
    else missed[i] = ease(0.72, 0.92, on / span) * darker * ease(0.06, 0.2, H.k[i]) * (1 - ease(0.02, 0.04, oh[i] / S));
  }
  const up = (m) => enlarge(m, w2, h2, w, h);
  return {
    line,
    gap: up(gap),
    zone: up(blur(gap, w2, h2, S2 * 0.0028).map((v) => clamp(v * 2.2))),
    missed: up(blur(missed, w2, h2, 0.6)),
    colours: weave([...F.c, ...B.c, ...H.c, ...B.wide.c], w2, h2),
  };
}
/** How much of the light in a pixel (linear r, g, b) comes from the person's side of the line: colours `v[f]` over `v[k]`. */
export function sharePerson(r, g, b, v, f, k) {
  const [d0, d1, d2] = [v[f] - v[k], v[f + 1] - v[k + 1], v[f + 2] - v[k + 2]];
  const a = clamp(((r - v[k]) * d0 + (g - v[k + 1]) * d1 + (b - v[k + 2]) * d2) / (d0 * d0 + d1 * d1 + d2 * d2 + 1e-6));
  return clamp((a * luma(v[f], v[f + 1], v[f + 2])) / Math.max(luma(r, g, b), 1e-4));
}

// The biggest soft shape in `s`: half the width of a face or an arm, in pixels.
function halfWidth(s, w, h) {
  const d = distance(each(s.length, (i) => (s[i] > 0.5 ? 1 : 0)), w, h);
  const v = pick(d, (i) => d[i] > 0);
  return v.length > 60 ? rank(v, 0.97) : 0;
}

// `light` over skin, with anything dark and no wider than 2r lifted to what's round it.
function overEyes(light, skin, w, h, r) {
  const wide = highest(each(light.length, (i) => (skin[i] > 0.3 ? light[i] : -Infinity)), w, h, r);
  const back = lowest(wide.map((v) => (v > -Infinity ? v : Infinity)), w, h, r);
  return blur(each(light.length, (i) => (back[i] < Infinity ? Math.max(back[i], light[i]) : light[i])), w, h, r * 0.4);
}

// What skin's colour says about it, as maps. `plain`: as colourful as the skin
// round it, so if it's darker it's only in shade (brows, lashes and beards are
// greyer, and lips redder). It can't tell in light so blue or hazy that skin has
// hardly any colour. `nearly`: at least somewhat. `white`: whiter than the skin
// round it, as a shine is.
function skinTones(small, y, skin, w, h, scale) {
  const at = (f, k) => near(f, skin, w, h, Math.max(0.6, scale * k));
  const [gold, rose] = [2, 1].map((c) => each(y.length, (i) => (small[0][i] - small[c][i]) / y[i]));
  const [about, roseBy] = [gold, rose].map((f) => at(f, 0.6));
  const less = (f) => each(y.length, (i) => (about[i] - f[i]) / (Math.abs(about[i]) + 0.3));
  const [here, close, roseHere] = [less(at(gold, 0.05)), less(at(gold, 0.025)), at(rose, 0.05)];
  return {
    plain: each(y.length, (i) => (1 - ease(0.12, 0.35, here[i])) * (1 - ease(0.15, 0.45, roseHere[i] - roseBy[i])) * ease(0.3, 0.6, about[i])),
    nearly: here.map((v) => 1 - ease(0.35, 0.75, v)),
    white: close.map((v) => ease(0.1, 0.3, v)),
  };
}

// Which way skin faces, as if every limb were round: `front` is 1 toward the
// camera, 0 edge-on. `broad` is how wide it is there: 1 a face, 0 a finger.
function facing(s, w, h, R) {
  const r = R * 0.4;
  const out = distance(each(s.length, (i) => (s[i] > 0.45 ? 0 : 1)), w, h);
  const back = distance(each(s.length, (i) => (out[i] <= r ? 1 : 0)), w, h); // eyes and brows don't make a dent
  const d = distance(each(s.length, (i) => (back[i] > r ? 1 : 0)), w, h);
  const most = blur(highest(d, w, h, Math.max(1, Math.round(R * 0.7))), w, h, R * 0.3);
  const n = each(s.length, (i) => { const t = 1 - clamp(d[i] / Math.max(most[i] * 0.92, 1)); return Math.sqrt(Math.max(0, 1 - t * t)); });
  return { front: blur(n, w, h, R * 0.12), broad: most.map((v) => ease(0.45, 0.9, v / R)) };
}

// How the lights on a face are drawn out: `lights` is how bright each bit of it
// is beside plain skin (in logs) and `most` how far to go. Gives back the middle
// one (`from`), and a table of how much to add from there up, in steps. GLEAM is
// the look's: how far above the middle one the brightest 20%, 10%, 5%... are.
const GLEAM = [[0.5, 0], [0.8, 0.3], [0.9, 0.46], [0.95, 0.65], [0.98, 0.9], [0.995, 1.18]];
const STEP = 1 / 64;
function gleamCurve(lights, most) {
  const sorted = Float32Array.from(lights).sort();
  const at = (q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.round(q * (sorted.length - 1)))] : 0);
  const x = GLEAM.map(([q]) => at(q));
  const y = [x[0]];
  for (let j = 1; j < x.length; j++) {
    const wide = Math.max(x[j] - x[j - 1], 0.01);
    y.push(y[j - 1] + wide * clamp(1 + most * ((GLEAM[j][1] - GLEAM[j - 1][1]) / wide - 1), 0.3, 3.1));
  }
  const last = x.length - 1;
  const add = Float32Array.from({ length: 3 / STEP + 2 }, (_, i) => {
    const d = x[0] + i * STEP;
    if (d >= x[last]) return y[last] - x[last] - 0.5 * most * (d - x[last]);
    let j = 1;
    while (d > x[j]) j++;
    return y[j - 1] + (y[j] - y[j - 1]) * ((d - x[j - 1]) / Math.max(x[j] - x[j - 1], 1e-6)) - d;
  });
  return { from: x[0], add };
}
const drawn = ({ from, add }, d) => {
  if (d <= from) return 0;
  const v = clamp((d - from) / STEP, 0, add.length - 1.001);
  const i = v | 0;
  return add[i] + (add[i + 1] - add[i]) * (v - i);
};

const LINE = 0.42;
/**
 * Light eases into white instead of clipping, by as much as was added: `y` is
 * how bright a pixel was, `g` how much brighter it's getting. White stays white
 * and a photo that needed no light keeps every highlight.
 */
export function eased(y, g) {
  const x = y * g;
  if (g <= 1) return x;
  const film = x / (1 + y * (g - 1));
  const hot = x > LINE ? LINE + 0.55 * (1 - Math.exp(-(x - LINE) / 0.55)) : x;
  return film + (hot - film) * ease(1.1, 1.7, g);
}

/**
 * Everything the flash does to people, as maps for `develop` in lib/flash.js to
 * follow. `maps` is what lib/outline.js traced and `m0` all of it together;
 * `lin` and `grey` a w x h copy of the photo as light and as stored, `small`
 * the light at half that size again; `day` how much of a daylight scene it is, and
 * `open` whether there's nothing but sky or plain wall above them.
 */
export function lightPeople({ maps, m0, lin, grey, small, w, h, w2, h2, day, open }) {
  const n = w * h;
  const n2 = w2 * h2;
  const S = Math.max(w, h);
  const S2 = Math.max(w2, h2);
  const half = (m) => shrink(m, w, h, w2, h2);

  // Who's what: `m` a person, and of that `s` skin, `hair`, and the `rest`.
  const edge = outlineOf(m0, maps, small, w, h, w2, h2);
  const all = each(n, (i) => Math.max(m0[i], edge.missed[i]));
  const m = each(n, (i) => ease(0.05, 0.95, all[i]) * (1 - edge.gap[i]));
  const Y = each(n, (i) => luma(lin[0][i], lin[1][i], lin[2][i]));
  const lg = each(n, (i) => Math.log(Math.max(Y[i], 0.0012)));
  let s = each(n, (i) => clamp(maps.skin[i]) * m[i]);
  const R = Math.min(Math.max(halfWidth(s, w, h), S * 0.012), S * 0.11);
  // Eyes, brows, beards and straps are much darker than the skin round them, and
  // aren't lit as skin. An arm in deep shade is, if it's still the colour of skin.
  const scale = (R * S2) / S;
  const y2 = each(n2, (i) => Math.max(luma(small[0][i], small[1][i], small[2][i]), 1e-5));
  const anySkin = each(n, (i) => s[i] + 0.004 * m[i]);
  const { white, ...tones } = skinTones(small, y2, half(anySkin), w2, h2, scale);
  const [plain, nearly] = [tones.plain, tones.nearly].map((f) => enlarge(f, w2, h2, w, h));
  const [round, broadly] = [0.75, 0.25].map((k) => near(lg, anySkin, w, h, R * k));
  const fineLight = blur(lg, w, h, S * 0.0022);
  // Something dark and narrow on a face is an eyelid or a lip, whatever its
  // colour. Anywhere else it's a crease, unless it has a crisp edge: a strap, a
  // watch, ink.
  const byHead = blur(each(n, (i) => maps.head[i] * m[i]), w, h, R * 0.3);
  const [finely, softly] = [S * 0.0022, Math.max(S * 0.0035, R * 0.06)].map((k) => near(lg, anySkin, w, h, k));
  const crisp = highest(each(n, (i) => Math.abs(finely[i] - softly[i]) * ease(0.1, 0.5, s[i])), w, h, Math.max(1, Math.round(R * 0.15)));
  const skin0 = each(n, (i) => {
    const crease = (1 - ease(0.1, 0.5, byHead[i])) * (1 - ease(0.12, 0.3, crisp[i]));
    const shade = plain[i] * Math.max(ease(0.8, 1.6, round[i] - broadly[i]), 1 - ease(0.15, 0.5, broadly[i] - fineLight[i]));
    return clamp(maps.skin[i]) * Math.max(ease(-1.7, -0.7, fineLight[i] - round[i]), shade, nearly[i] * crease);
  });
  s = each(n, (i) => skin0[i] * m[i]);
  const hair0 = each(n, (i) => clamp(maps.hair[i] + edge.missed[i]));
  const hair = each(n, (i) => hair0[i] * m[i]);
  const rest = each(n, (i) => clamp(m[i] - s[i] - hair[i]));
  const skins = each(n, (i) => s[i] + 0.004 * m[i]);
  const hairs = each(n, (i) => hair[i] + 0.002);
  const skin2 = half(skins);

  // How much light. (Brightness is all in logs from here, so adding is brightening.)
  const skinLight = pick(lg, (i) => s[i] > 0.6);
  const bare = skinLight.length > 90;
  const anyone = bare ? skinLight : pick(lg, (i) => m[i] > 0.6);
  const middle = anyone.length ? rank(anyone, 0.5) : Math.log(0.12);
  const was = lightness(Math.exp(middle));
  const deep = distance(each(n, (i) => (all[i] > 0.97 ? 1 : 0)), w, h);
  const smooth = blur(Y, w, h, S * 0.0015);
  const worn = pick(smooth, (i) => deep[i] > S * 0.008);
  const whites = worn.length > 60 ? rank(worn, 0.9) : 0.2;
  const times = lightFor(Math.exp(middle), whites);
  const gain = Math.log(times);
  const adds = ease(0.92, 1.25, times); // 0 for a photo the phone's own flash lit: it has all this already
  const dimmer = ease(2.4, 5.5, times); // 1 for one that was really dark
  const lit = Math.exp(middle) * times;

  // How far the room goes down: exposed for lit skin, it's what's left of its
  // own light. The dimmer the light on their faces was, the more of it is flash,
  // and the darker the rest; a room that's dark already, or an open sky at dusk,
  // is let be more.
  const behind = pick(lg, (i) => all[i] < 0.05);
  const room = behind.length > 60 ? Math.exp(behind.reduce((a, b) => a + b, 0) / behind.length) : 0.15;
  const [dim, bright] = [1 - ease(22, 36, was), lightness(room)];
  const ratio = Math.exp(middle) / room;
  const below = day * Math.max(1.35, 3.6 * ratio) + (1 - day) * clamp(4.2 * ratio, 4.6, 5.6) * (1 + 2.6 * dim * ease(18, 34, bright));
  const least = day * (0.42 + 0.5 * (1 - ease(35, 55, bright))) + (1 - day) * (0.24 + 0.2 * open - 0.11 * dim);
  const bg = clamp(lit / below / room, least, 0.9 - 0.12 * adds);
  const part = clamp(1 - bg / times); // of the light on them that's now the flash's

  // Straight-on light on each kind of thing: skin (`gs`), hair (`gh`) and
  // clothes (`gc`). `about` is how bright skin is round here, and `ground` more
  // closely, with the edges of shadows kept.
  const about = near(lg, skins, w, h, R * 0.75);
  const closely = levels(lg, skins, w, h, R * 0.2, 0.04);
  // On a face, only what's bigger than an eye is shade: anything smaller is lit
  // the same as what's round it, so eyes and brows stay as dark as they were.
  // (By the size of the faces here: in a group they're small beside the rest.)
  const faceWide = halfWidth(each(n, (i) => (maps.head[i] > 0.5 ? clamp(maps.skin[i]) : 0)), w, h) || R;
  const past = overEyes(closely, s, w, h, Math.max(1, Math.round(Math.min(faceWide, R) * 0.27)));
  const ground = each(n, (i) => closely[i] + Math.max(past[i] - closely[i], 0) * ease(0.1, 0.5, byHead[i]));
  const s2 = half(s);
  const { front, broad } = facing(s2, w2, h2, scale);
  // (A real shine is whiter than the skin under it, and small. At the edge of a
  // face it's only what's behind them, and a whole cheek of it is a window's light.)
  const shineWide = Math.max(1, Math.round(R * 0.16));
  const flat = highest(lowest(fineLight, w, h, shineWide), w, h, shineWide);
  const shiny = enlarge(each(n2, (i) => white[i] * ease(0.5, 0.85, front[i])), w2, h2, w, h);
  const head = each(n, (i) => (maps.head[i] * m[i] > 0.5 ? 1 : 0));
  const heads = head.reduce((a, b) => a + b, 0) > 60;
  const fall = blur(heads ? head : m, w, h, Math.max(R * 4.5, S * 0.2)); // strongest at their faces
  const top = heads ? rank(pick(fall, (i) => head[i] > 0.5), 0.6) : fall.reduce((a, b) => Math.max(a, b), 0);
  const more = Math.max(Math.exp(Math.max(gain, 0)) - 1, 0.12);
  const how = 0.2 + 0.8 * adds;
  // What's left of shade, or of a patch of sun, that was `x` darker or brighter
  // than plain skin, now that most of the light is the same everywhere.
  const mostly = 0.92 * Math.max(part, 0.6);
  const left = (x) => Math.log((1 - mostly) * Math.exp(x) + mostly);
  const strands = pick(lg, (i) => hair[i] > 0.6);
  const hairMiddle = strands.length > 60 ? rank(strands, 0.5) : middle - 1;
  const [hairHere, hairWide] = [0.6, 1.4].map((k) => near(lg, hairs, w, h, R * k));
  // Two people beside each other can have quite different skin, so not all of
  // the difference between their faces is the light: `own` is what's theirs.
  // (Judged face against face: an arm in shade says nothing about a face.)
  const faces = each(n, (i) => head[i] * s[i]);
  let own = new Float32Array(n);
  const faceLight = pick(lg, (i) => faces[i] > 0.6);
  if (bare && faceLight.length > 60) {
    const usual = rank(faceLight, 0.5);
    const [close2, far2] = [1.3, 5].map((k) => { const under = blur(faces, w, h, R * k); return { under, face: near(lg, faces, w, h, R * k, under) }; });
    own = each(n, (i) => {
      const face = far2.face[i] + (close2.face[i] - far2.face[i]) * ease(0.02, 0.2, close2.under[i]);
      return 0.4 * clamp(face - usual, -1, 1) * ease(0.001, 0.02, far2.under[i]);
    });
  }
  const golden = near(each(n, (i) => (lin[0][i] - lin[2][i]) / Math.max(Y[i], 0.004)), hairs, w, h, R * 0.6);
  const strong = ease(1.6, 3.6, times);
  // (`aim` is how bright plain skin should come out there.)
  const [gs, gh, gc, mixed, aim, spec] = Array.from({ length: 6 }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) {
    const far = clamp(fall[i] / Math.max(top, 1e-4));
    const x = clamp(ground[i] - middle - own[i], -3, 1.6);
    // Strongest on their faces, less on arms and further down. Fair hair goes
    // with fair skin, which gives back more of a flash.
    const fairer = ease(-1.1, -0.3, hairWide[i] - about[i]) * ease(0.4, 0.8, golden[i]);
    const given = how * (0.15 * fairer - 0.22 * (1 - ease(0.1, 0.6, byHead[i])) - 0.25 * (1 - far));
    aim[i] = middle + gain + own[i] + given;
    spec[i] = shiny[i] * Math.max(1 - ease(0.7, 1.2, x), ease(0.05, 0.25, fineLight[i] - flat[i]));
    gs[i] = clamp(gain + given + how * (left(x) - x) * (x < 0 ? 0.7 + 0.3 * plain[i] : 1 - 0.7 * spec[i]), -0.7, 3);
    // (A glass in the hand is mostly what's behind it.)
    gc[i] = clamp(Math.log1p(more * 0.62 * (0.4 + 0.6 * far) * (1 - 0.7 * maps.held[i])) - 0.22 * clamp(about[i] - middle, -1.5, 1), -0.7, 2.8);
    // Dark hair gives back little of the light, and any hair less where it thins
    // out. Grey that isn't as bright as their skin is dark hair with the sky or
    // the sun's haze on it, which goes the way of the room.
    const beside = 0.5 * (hairHere[i] + hairWide[i]) - about[i];
    const haze = (1 - ease(0.05 + 0.25 * strong, 0.35 + 0.45 * strong, golden[i])) * (1 - ease(-0.5, 0.1, beside));
    const fair = ease(-2.3, -0.7, beside) * (1 - 0.8 * haze);
    const thin = 1 - 0.55 * ease(1, 3, more) * (1 - ease(0.002, 0.014, deep[i] / S));
    const usual = hairWide[i] + 0.5 * (hairMiddle - hairWide[i]);
    gh[i] = clamp(Math.log1p(more * thin * (0.17 + 0.45 * fair)) - 0.6 * part * strong * haze * ease(-2.1, -1.2, beside) - 0.4 * (0.3 + 0.7 * adds) * clamp(hairHere[i] - usual, -1.2, 1.2), -0.7, 2.8);
    mixed[i] = (gs[i] * s[i] + gh[i] * hair[i] + gc[i] * rest[i]) / (s[i] + hair[i] + rest[i] + 1e-4);
  }

  // Whatever colour the room threw on them fades, as most of the light is now
  // the flash's: skin goes back to a hue skin has, and what's by it follows.
  const warmth = [0, 1, 2].map(() => new Float32Array(n2));
  const evenLab = (c, y) => toLab(...c.map((v) => Math.min(1, (v / y) * 0.22))); // as if it were all equally bright
  const sure = bare ? ease(0.0015, 0.006, skinLight.length / n) * ease(18, 30, was) : 0;
  if (sure > 0) {
    const reach = Math.max((R * 2.4 * S2) / S, S2 * 0.07);
    const under = blur(skin2, w2, h2, reach);
    const local = small.map((f) => near(f, skin2, w2, h2, reach, under));
    const mixed2 = half(mixed);
    const theirs = pick(each(n2, (i) => { const [, a, b] = evenLab(small.map((f) => f[i]), y2[i]); return Math.hypot(a, b); }), (i) => skin2[i] > 0.6);
    const usual = theirs.length ? clamp(rank(theirs, 0.5), 22, 36) : 30;
    for (let i = 0; i < n2; i++) {
      const c = local.map((f) => f[i]);
      const y = Math.max(luma(...c), 1e-5);
      const [L, a, b] = evenLab(c, y);
      const C = Math.hypot(a, b);
      let hue = hueOf(a, b);
      if (hue < -110) hue += 360;
      const to = C < 6 ? 52 : clamp(hue, 46, 60); // any natural skin
      let rich = clamp(C, 20, 46);
      rich += (usual - rich) * 0.5 * part; // one light, so more of one colour
      rich += (32 - rich) * ease(4, 40, to - hue);
      const o = fromLab(L, rich * Math.cos(to * DEG), rich * Math.sin(to * DEG)).map((v) => clamp(v));
      const oy = Math.max(luma(...o), 1e-5);
      const share = clamp(1 - bg / Math.max(Math.exp(mixed2[i]), 1e-3), 0, 0.85) * sure * ease(0.004, 0.06, under[i]);
      for (let j = 0; j < 3; j++) warmth[j][i] = share * Math.log(clamp(o[j] / oy / Math.max(c[j] / y, 0.02), 0.45, 2.4));
    }
  }

  // A window or an open sky leaves one side of a face grey or blue. Next to a
  // flash there's hardly any of that left, so it goes back to the colour of the
  // rest of them: teeth and eyes there too, as it's the light that was blue. (Not
  // where they were gold already, or far brighter than skin: that's face paint.)
  const tint = small.map((f) => each(n2, (i) => f[i] / y2[i]));
  const tintAt = (k, weight) => tint.map((f) => near(f, weight, w2, h2, Math.max(0.8, scale * k)));
  const patch = tintAt(0.18, skin2);
  const plainly = each(n2, (i) => skin2[i] * Math.exp(-(((tint[0][i] - tint[2][i] - patch[0][i] + patch[2][i]) / 0.25) ** 2)));
  const [here, whole] = [tintAt(0.18, plainly), tintAt(2, skin2)];
  const onSkin = blur(skin2, w2, h2, Math.max(0.8, scale * 0.12)); // black hair stays black
  const lg2 = half(lg);
  const [lightHere, lightWhole] = [0.18, 2].map((k) => near(lg2, skin2, w2, h2, Math.max(0.8, scale * k)));
  for (let i = 0; i < n2; i++) {
    const [gold, usual] = [here, whole].map((t) => t[0][i] - t[2][i]);
    const grey = ease(0.25, 0.65, 1 - gold / Math.max(usual, 0.2)) * (1 - ease(0.3, 0.5, gold)) * (1 - ease(0.45, 0.9, lightHere[i] - lightWhole[i])) * ease(0.35, 0.8, onSkin[i]);
    if (grey > 0) for (let j = 0; j < 3; j++) warmth[j][i] += 0.85 * part * adds * grey * Math.log(clamp(whole[j][i] / Math.max(here[j][i], 0.02), 0.4, 2.5));
  }

  // Straight-on light doesn't pick out blotches. Broader than a pore and
  // narrower than a feature, they're eased; real texture stays.
  const T10 = near(lg, skins, w, h, R * 0.1);
  const texture = near(lg, skins, w, h, Math.max(0.6, R * 0.024));
  const calm = 0.26 + 0.4 * dimmer;
  const blotch = each(n, (i) => { const t = texture[i] - T10[i]; return -calm * t * Math.exp(-((t / 0.2) ** 2)) * (t < 0 ? 1.15 : 0.7) * s[i]; });

  // The shape of the light: strongest on what faces the camera.
  const shape = each(n2, (i) => Math.log(1 + (0.14 - 0.42 * (1 - front[i])) * (0.35 + 0.65 * adds)));
  // And the shine. Hit by a flash, a face goes from plain skin to a soft gleam to
  // a few bright points, with no hard edge anywhere: so its own lights, from the
  // middle up, are drawn out to where the look has them. Fingers don't shine, and
  // arms less in a photo that was really dark, where it would be mostly noise.
  const byFace = blur(head, w, h, R * 0.5);
  const [formed, width, facingUs] = [shape, broad, front].map((f) => enlarge(f, w2, h2, w, h));
  const lights = each(n, (i) => texture[i] + blotch[i] + gs[i] + formed[i] - aim[i] + 0.3 * spec[i]);
  const onFace = each(n, (i) => (heads ? ease(0.1, 0.5, byFace[i]) : 0));
  // A soft gleam in the middle of a face; along an arm, more of a streak.
  const [face, body] = [[0.22, 5], [0.3, 12]].map(([by, narrow]) => each(n, (i) => lights[i] + by * facingUs[i] ** narrow));
  const drawOut = (l, on) => {
    const seen = pick(l, (i) => s[i] > 0.6 && l[i] > -0.7 && on(i));
    return gleamCurve(seen.length > 90 ? seen : pick(l, (i) => s[i] > 0.6), 0.95 * adds);
  };
  const [ofFace, ofBody] = [drawOut(face, (i) => onFace[i] > 0.8), drawOut(body, (i) => onFace[i] < 0.2)];
  const shine = each(n, (i) => {
    const f = onFace[i];
    return ((f > 0 ? f * drawn(ofFace, face[i]) : 0) + (f < 1 ? (1 - f) * (1 - 0.55 * dimmer) * drawn(ofBody, body[i]) : 0)) * (0.2 + 0.8 * width[i]) * s[i];
  });
  // How bright skin is now where it'll come out plain.
  const [aim2, gs2] = [aim, gs].map(half);
  const level = each(n2, (i) => aim2[i] - gs2[i] - shape[i]);

  // Skin that came out blue, purple or green was under coloured light.
  let [odd, skin] = [0, 0];
  for (let i = 0; i < n2; i++) if (s2[i] > 0.6) {
    const [, a, b] = toLab(small[0][i], small[1][i], small[2][i]);
    skin++;
    if (Math.hypot(a, b) > 12 && nearHue(hueOf(a, b), 48, 45) < 0.35) odd++;
  }

  const fine10 = Math.max(0.8, (R * 0.1 * S2) / S);
  const under10 = blur(skin2, w2, h2, (R * 0.1 * S2) / S);
  const [red, blue] = [0, 2].map((c) => near(each(n2, (i) => small[c][i] / y2[i]), skin2, w2, h2, fine10, under10));
  const hairClose = near(lg, hairs, w, h, R * 0.16);
  const allClose = near(lg, each(n, (i) => m[i] + 0.002), w, h, R * 0.3);
  const settled = guided(grey, [all, skin0, hair0], w, h, Math.max(1, Math.round(S * 0.0025)), 2e-4);
  return {
    bg,
    edge,
    // For every pixel, from soft maps: light on skin, hair and clothes; how
    // bright plain skin, hair and everything is about here; the shape of the
    // light; its colour; and skin's own colour about here.
    soft: weave([gs2, ...[gh, gc].map(half), level, half(hairClose), half(allClose), shape, ...warmth, red, blue], w2, h2),
    // And from finer ones: who's what (as a line on the photo's own grey, so it
    // follows every edge), blotches, shine, and where the outline needs a second look.
    fine: weave([...settled.flatMap(({ a, b }) => [a, b]), blotch, shine, edge.line, edge.zone], w, h),
    small: { m: half(m), s: s2, hair: half(hair), blotch: half(blotch), shine: half(shine) },
    even: 0.34 * adds - 0.62 * dimmer - 0.5 * ease(5, 8, times), // how far the darks of a face draw in
    tone: {
      was,
      light: Math.max(lightness(lit), Math.min(60, lightness((Math.exp(middle) * 0.92) / Math.max(whites, 0.02)))),
      cast: skin > 60 ? ease(0.15, 0.6, odd / skin) : 0,
    },
  };
}
