// What the flash does to people in a Rolls photo (lib/flash.js has the rest of
// the look). Nothing's generated: it's worked out from the camera's own pixels
// and where lib/outline.js traced hair, skin and clothes, the way light behaves:
// - how much: enough to bring skin to where a flash leaves it (lighter at night
//   than by day, and on fair people than dark), judged against the brightest
//   things they're wearing, so dark skin stays dark, and two people beside each
//   other keep their own;
// - straight-on light is even: it fills one-sided shade and evens out patches of
//   sun, and falls away at the edges of a face or an arm and down the body;
// - it's white: whatever colour the room threw on them mostly goes, and a white
//   shirt under yellow lamps comes out white;
// - skin gleams. What a face already has, its own soft lights and any real
//   shine, is drawn out to how a flash leaves it. On top goes the flash's own
//   reflection, small and near white, where it falls on a face (lib/faces.js);
// - dark hair and black clothes give little of it back, and stay dark.
// The numbers come from measuring before-and-after pairs of the look.

import { DEG, fromLab, hueOf, lightness, luma, luminance, nearHue, toLab } from "./filmColour";
import { findFaces } from "./faces";
import { clumps } from "./people";
import { blur, clamp, distance, each, ease, enlarge, guided, highest, levels, lowest, near, pick, rank, shrink, weave } from "./filters";

/**
 * How much light the flash adds to skin: a multiplier. `skin` is how bright the
 * middle of it is now, `to` how light a flash leaves it, and `whites` the
 * brightest things people have on: a white shirt that's nearly white already
 * can't take much more, so skin that's dark beside one is dark skin, not a
 * dark photo.
 */
export function lightFor(skin, whites, to = 60) {
  const L = lightness(skin);
  const want = luminance(L + (to - L) * (L < to ? 0.86 : 0.25)) / skin;
  if (want <= 1) return want;
  const most = 0.92 / Math.max(whites, 0.05);
  // (But however dark skin is, a flash shows it, and a white shirt goes white.)
  return Math.max(want * (1 + (want / most) ** 4) ** -0.25, Math.min(want, luminance(38) / skin));
}

/**
 * Where the outline needs a second look, pixel by pixel. Right at it a pixel is
 * part person, part wall: a dark strand over a bright wall is nearly all wall,
 * fair hair over the night nearly all hair. So here are the colours each side
 * of the line, for `sharePerson` to work out how much is which.
 */
function outlineOf(m0, maps, lin, small, w, h, w2, h2) {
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
  // How far that can be trusted: tried on pixels that are plainly one or the
  // other. Dark strands over dark trees come out wrong as often as not.
  const known = each(n2, (i) => (I[i] > 0.9 || O[i] > 0.9 ? Math.min(F.k[i], B.k[i]) : 0));
  const wrong = near(each(n2, (i) => {
    let [on, span] = [0, 1e-6];
    for (let c = 0; c < 3; c++) { const d = F.c[c][i] - B.c[c][i]; on += (small[c][i] - B.c[c][i]) * d; span += d * d; }
    return (clamp(on / span) - (I[i] > 0.5 ? 1 : 0)) ** 2;
  }), known, w2, h2, S2 * 0.016);
  const di = distance(each(n, (i) => (m0[i] > 0.5 ? 1 : 0)), w, h);
  const dout = distance(each(n, (i) => (m0[i] > 0.5 ? 0 : 1)), w, h);
  const clear2 = each(n2, (i) => {
    const [fy, by] = [F, B].map((s) => luma(s.c[0][i], s.c[1][i], s.c[2][i]));
    const apart = Math.hypot(F.c[0][i] - B.c[0][i], F.c[1][i] - B.c[1][i], F.c[2][i] - B.c[2][i]) / (Math.max(fy, by) + 0.01);
    return ease(0.22, 0.6, apart) * (1 - ease(0.05, 0.16, wrong[i]));
  });
  const [clear, sided] = [each(n2, (i) => clear2[i] * F.k[i] * B.k[i]), each(n2, (i) => (1 - ease(0.2, 0.7, clear2[i])) * F.k[i] * B.k[i])].map((f) => enlarge(f, w2, h2, w, h));
  // Told apart by brightness, every pixel can be. If it's mostly by colour (hair
  // over trees), one by one they come out speckled, so that's settled here, over a
  // few at a time. And where the two sides look alike there's no edge to follow,
  // and trying to only makes it ragged: a soft one is better.
  const near0 = each(n, (i) => clear[i] * (m0[i] > 0.5 ? 1 - ease(0.0035, 0.0085, di[i] / S) : 1 - ease(0.0025, 0.006, dout[i] / S)));
  const crisp = enlarge(each(n2, (i) => ease(0.45, 1.1, Math.abs(Math.log((luma(F.c[0][i], F.c[1][i], F.c[2][i]) + 0.004) / (luma(B.c[0][i], B.c[1][i], B.c[2][i]) + 0.004))))), w2, h2, w, h);
  const line = each(n, (i) => near0[i] * crisp[i]);
  const sides = [...F.c, ...B.c].map((f) => enlarge(f, w2, h2, w, h));
  const v = new Float32Array(6);
  const share = blur(each(n, (i) => {
    if (near0[i] < 0.01 || crisp[i] > 0.99) return m0[i];
    for (let c = 0; c < 6; c++) v[c] = sides[c][i];
    return sharePerson(lin[0][i], lin[1][i], lin[2][i], v, 0, 3);
  }), w, h, 0.9);
  const soft = blur(m0, w, h, S * 0.004);
  const shift = each(n, (i) => {
    const vague = sided[i] * (1 - ease(0.006, 0.012, Math.max(di[i], dout[i]) / S));
    return (soft[i] - m0[i]) * vague + (share[i] - m0[i]) * near0[i] * (1 - crisp[i]);
  });

  // Dark hair on something brighter: the wall seen through a gap between curls
  // isn't hair, and hair the outline missed still is.
  const [mh, hh, sh, dh, oh] = [m0, maps.hair, maps.skin, di, dout].map(half);
  const H = mean(each(n2, (i) => (hh[i] > 0.7 ? mh[i] : 0)), S2 * 0.026);
  const K = mean(each(n2, (i) => (sh[i] > 0.7 && dh[i] > S * 0.022 ? 1 : 0)), S2 * 0.05);
  // The closest anything behind them comes to the colour at `i`, a little way round it.
  const likeWall = (i) => {
    const [x, y] = [i % w2, (i / w2) | 0];
    const size = Math.hypot(small[0][i], small[1][i], small[2][i]) + 0.02;
    let best = 1;
    for (let r = 1; r < 6; r++) for (let t = 0; t < 16; t++) {
      const [u, v] = [Math.round(x + r * S2 * 0.007 * Math.cos(t * 0.3927)), Math.round(y + r * S2 * 0.007 * Math.sin(t * 0.3927))];
      const j = v * w2 + u;
      if (u < 0 || v < 0 || u >= w2 || v >= h2 || O[j] < 0.9) continue;
      best = Math.min(best, Math.hypot(small[0][i] - small[0][j], small[1][i] - small[1][j], small[2][i] - small[2][j]) / size);
    }
    return best;
  };
  const gap = new Float32Array(n2);
  const missed = new Float32Array(n2);
  for (let i = 0; i < n2; i++) {
    if (H.k[i] < 0.02 || B.wide.k[i] < 0.005) continue;
    const hy = luma(H.c[0][i], H.c[1][i], H.c[2][i]);
    const by = luma(B.wide.c[0][i], B.wide.c[1][i], B.wide.c[2][i]);
    const darker = ease(1.1, 1.9, Math.log((by + 0.004) / (hy + 0.004)));
    if (darker <= 0) continue;
    let [off, on, span, skin] = [0, 0, 1e-8, 0];
    for (let c = 0; c < 3; c++) { const d = H.c[c][i] - B.wide.c[c][i]; const e = small[c][i] - B.wide.c[c][i]; off += e * e; on += e * d; span += d * d; skin += (small[c][i] - K.c[c][i]) ** 2; }
    // (What's between their hair and their glasses can look like skin to a model.)
    let flesh = ease(0.2, 0.6, sh[i]);
    const bright = Math.hypot(small[0][i], small[1][i], small[2][i]);
    if (flesh > 0 && mh[i] > 0.4 && K.k[i] > 0.01 && Math.sqrt(skin) > 0.6 * bright) {
      const wall = likeWall(i);
      const same = (1 - ease(0.24, 0.4, wall)) * ease(0.6, 0.8, Math.sqrt(skin) / bright);
      flesh *= 1 - same;
      if (same > 0.5) off = 0;
    }
    if (mh[i] > 0.5) gap[i] = (1 - ease(0.35, 0.72, Math.sqrt(off / span))) * darker * ease(0.05, 0.2, H.k[i]) * ease(0.02, 0.08, B.wide.k[i]) * (1 - ease(0.024, 0.042, dh[i] / S)) * (1 - flesh);
    else missed[i] = ease(0.72, 0.92, on / span) * darker * ease(0.06, 0.2, H.k[i]) * (1 - ease(0.02, 0.04, oh[i] / S));
  }
  // What's left on its own once the gaps are out is a gap too.
  const label = new Int32Array(n2);
  const parts = clumps((i) => mh[i] * (1 - gap[i]) > 0.4, w2, h2, label);
  const bits = new Set(parts.filter((c) => c.count < Math.min(parts[0].count * 0.02, n2 * 0.002)).map((c) => c.id));
  if (bits.size) {
    const round = blur(gap, w2, h2, S2 * 0.006);
    const cut = each(n2, (i) => (bits.has(label[i]) && round[i] > 0.1 ? 1 : 0));
    const wide = highest(cut, w2, h2, 1);
    for (let i = 0; i < n2; i++) if (wide[i]) gap[i] = Math.max(gap[i], cut[i], mh[i] < 0.9 || bits.has(label[i]) ? 1 : 0);
  }
  const up = (m) => enlarge(m, w2, h2, w, h);
  return {
    line,
    shift,
    gap: up(gap),
    zone: up(blur(gap, w2, h2, S2 * 0.0028).map((v) => clamp(v * 2.2))),
    missed: up(blur(missed, w2, h2, 0.6)),
    colours: weave([...F.c, ...B.c, ...H.c, ...B.wide.c], w2, h2),
  };
}
/**
 * How much of the light in a pixel (linear r, g, b) comes from the person's side
 * of the line: colours `v[f]` over `v[k]`. Less than `from` of a pixel isn't them.
 */
export function sharePerson(r, g, b, v, f, k, from = 0) {
  const [d0, d1, d2] = [v[f] - v[k], v[f + 1] - v[k + 1], v[f + 2] - v[k + 2]];
  let a = clamp(((r - v[k]) * d0 + (g - v[k + 1]) * d1 + (b - v[k + 2]) * d2) / (d0 * d0 + d1 * d1 + d2 * d2 + 1e-6));
  if (from) a = ease(from, 1, a);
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
    whiter: close.map((v) => ease(0.4, 0.7, v)),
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

// Where a flash shines on a face, in units of the distance between the eyes:
// across, and down, from the middle of them; how far it moves as the head
// turns; how wide and how tall; its tilt; and how strong. Forehead, between
// the brows, bridge and tip of the nose, cheekbones, lips, chin.
const SHINES = [
  [0.1, -0.58, 0.35, 0.34, 0.17, 0, 0.9], [0, -0.14, 0.4, 0.09, 0.1, 0, 0.45], [0, 0.2, 0.6, 0.05, 0.22, 0, 0.6], [0, 0.56, 0.95, 0.1, 0.09, 0, 0.85],
  [-0.64, 0.46, 0.3, 0.21, 0.11, 0.5, 0.9], [0.64, 0.46, 0.3, 0.21, 0.11, -0.5, 0.9], [0, 1.2, 0.75, 0.15, 0.05, 0, 0.35], [0, 1.5, 0.6, 0.15, 0.1, 0, 0.55],
];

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
  const edge = outlineOf(m0, maps, lin, small, w, h, w2, h2);
  const about0 = blur(m0, w, h, S * 0.006);
  for (const map of [maps.hair, maps.skin, maps.rest]) { const by = blur(map, w, h, S * 0.006); for (let i = 0; i < n; i++) if (edge.shift[i]) map[i] = clamp(map[i] + (edge.shift[i] * by[i]) / (about0[i] + 1e-3)); }
  const all = each(n, (i) => Math.max(clamp(m0[i] + edge.shift[i]), edge.missed[i]));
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
  // Nor is jeans-grey on somebody whose skin is gold.
  const goldOf = near(each(n, (i) => (lin[0][i] - lin[2][i]) / Math.max(Y[i], 0.004)), anySkin, w, h, R * 0.3);
  const golds = pick(goldOf, (i) => s[i] > 0.6);
  const gold = golds.length ? rank(golds, 0.5) : 1;
  const jeans = each(n, (i) => ease(1, 1.5, gold) * (1 - ease(0.15, 0.4, goldOf[i] / gold)) * (1 - ease(0.05, 0.3, byHead[i])));
  const skin0 = each(n, (i) => {
    const crease = (1 - ease(0.1, 0.5, byHead[i])) * (1 - ease(0.12, 0.3, crisp[i]));
    const shade = plain[i] * Math.max(ease(0.8, 1.6, round[i] - broadly[i]), 1 - ease(0.15, 0.5, broadly[i] - fineLight[i]));
    return clamp(maps.skin[i]) * (1 - jeans[i]) * Math.max(ease(-1.7, -0.7, fineLight[i] - round[i]), shade, nearly[i] * crease);
  });
  s = each(n, (i) => skin0[i] * m[i]);
  // Too dark to be skin, and right by their hair: it's more of it, in shade.
  const byHair = blur(maps.hair, w, h, R * 0.3);
  const hair0 = each(n, (i) => clamp(maps.hair[i] + edge.missed[i] + (clamp(maps.skin[i]) * (1 - jeans[i]) - skin0[i]) * ease(0.12, 0.35, byHair[i])));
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
  // Skin comes out lighter where the flash is most of the light than where it
  // only helps the day's. And fair skin more than dark: fair hair is one sign of
  // it, and black hair with skin that's deep gold another.
  const strands = pick(lg, (i) => hair[i] > 0.6);
  const hairMiddle = strands.length > 60 ? rank(strands, 0.5) : middle - 1.3;
  const fairish = ease(-2.2, -0.6, hairMiddle - middle);
  // Black hair, going by its darkest strands: even that can have the sun on it.
  const dusky = strands.length > 60 ? ease(1.5, 2.2, middle - rank(strands, 0.2)) : 0.5;
  const deepish = (1 - fairish) * ease(1.4, 1.9, gold);
  const dark = 1 - ease(25, 45, was);
  const times = lightFor(Math.exp(middle), whites, 58.5 * day + (1 - day) * (60.5 + (3 + 5 * dark) * fairish - 13 * deepish));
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
  const [dim, bright] = [(1 - ease(22, 36, was)) * (1 - ease(45, 70, lightness(whites))), lightness(room)];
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
  const past = overEyes(closely, s, w, h, Math.max(3, Math.round(Math.min(faceWide, R) * 0.14)));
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
    // An arm keeps more of its own shading than a face does, but not a crease.
    const limb = 1 - ease(0.1, 0.6, byHead[i]);
    const kept = 1 - limb * (0.5 - 0.5 * ease(0.15, 0.6, about[i] - ground[i]));
    // Strongest on their faces, less on arms and further down. Fair hair goes
    // with fair skin, which gives back more of a flash.
    const fairer = ease(-1.1, -0.3, hairWide[i] - about[i]) * ease(0.4, 0.8, golden[i]);
    const given = how * (0.15 * fairer * (1 - 0.8 * ease(0, 0.5, x)) - 0.22 * limb - 0.25 * (1 - far));
    aim[i] = middle + gain + own[i] + given;
    spec[i] = shiny[i] * Math.max(1 - ease(0.7, 1.2, x), ease(0.05, 0.25, fineLight[i] - flat[i]));
    gs[i] = clamp(gain + given + how * (left(x) - x) * (x < 0 ? (0.7 + 0.3 * plain[i]) * kept : 1 - 0.7 * spec[i]), -0.7, 3);
    // (A glass in the hand is mostly what's behind it.)
    gc[i] = clamp(Math.log1p(more * 0.62 * (0.4 + 0.6 * far) * (1 - 0.7 * maps.held[i])) - 0.22 * clamp(about[i] - middle, -1.5, 1), -0.7, 2.8);
    if (maps.held[i] > 0.05) gc[i] -= maps.held[i] * Math.max(0, gc[i] + fineLight[i] - Math.log(0.42));
    // Eyes, brows and lashes are lit with the face they're on.
    const eyes = clamp(maps.skin[i] - skin0[i]) * ease(0.5, 0.9, byHead[i]);
    gc[i] += (gs[i] - 0.1 - gc[i]) * eyes;
    // Dark hair gives back little of the light, and any hair less where it thins
    // out. Grey that isn't as bright as their skin is dark hair with the sky or
    // the sun's haze on it, which goes the way of the room.
    const beside = 0.5 * (hairHere[i] + hairWide[i]) - about[i];
    const haze = (1 - ease(0.05 + 0.25 * strong, 0.35 + 0.45 * strong, golden[i])) * (1 - ease(-0.5, 0.1, beside));
    const fair = ease(-2.3, -0.7, beside) * (1 - 0.8 * haze);
    const thin = 1 - 0.55 * ease(1, 3, more) * (1 - ease(0.002, 0.014, deep[i] / S));
    const usual = hairWide[i] + 0.5 * (hairMiddle - hairWide[i]);
    gh[i] = clamp(Math.log1p(more * thin * (0.17 + (0.45 + 0.2 * dimmer) * fair) * (1 - 0.7 * ease(0, 0.5, beside))) - 0.6 * part * strong * haze * ease(-2.1, -1.2, beside) - 0.4 * (0.3 + 0.7 * adds) * clamp(hairHere[i] - usual, -1.2, 1.2), -0.7, 2.8);
    mixed[i] = (gs[i] * s[i] + gh[i] * hair[i] + gc[i] * rest[i]) / (s[i] + hair[i] + rest[i] + 1e-4);
  }

  // Clothes: the same light fills their shade. What's darker than the brightest
  // cloth near it, but the same colour, is a shadow on it. (A black bag over a
  // white shirt is far darker, and a blue stripe is another colour.)
  const cloth = each(n, (i) => rest[i] + 0.002 * m[i]);
  const folds = levels(lg, cloth, w, h, R * 0.2, 0.04);
  const cloth2 = half(cloth);
  const ofCloth = small.map((f) => each(n2, (i) => f[i] / y2[i]));
  const tintBy = (k, weight) => ofCloth.map((f) => near(f, weight, w2, h2, Math.max(0.8, scale * k)));
  const lit2 = each(n2, (i) => cloth2[i] * y2[i] ** 2);
  const [clothHere, clothLit] = [tintBy(0.3, cloth2), tintBy(1.4, lit2)];
  const brightest = enlarge(near(each(n2, (i) => Math.log(y2[i])), lit2, w2, h2, Math.max(0.8, scale * 1.4)), w2, h2, w, h);
  const same = enlarge(each(n2, (i) => 1 - ease(0.35, 0.8, Math.abs(clothHere[0][i] - clothLit[0][i]) + Math.abs(clothHere[2][i] - clothLit[2][i]))), w2, h2, w, h);
  const filled = each(n, (i) => {
    const x = clamp(folds[i] - brightest[i], -3, 0);
    return rest[i] * how * 0.62 * same[i] * (1 - ease(0.9, 1.9, -x)) * (left(x) - x);
  });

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

  // White clothes too, or nearly: by a flash they're white, not the lamps'
  // yellow or the evening's blue. Anything with a colour of its own keeps it.
  const whiten = [0, 1, 2].map(() => new Float32Array(n2));
  for (let i = 0; i < n2; i++) {
    const [r, g, b] = clothHere.map((f) => Math.max(f[i], 0.05));
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    const nearly = r > b ? 1 - ease(0.5, 0.95, spread) : 1 - ease(0.25, 0.6, spread);
    const white = nearly * ease(-1.6, -0.5, Math.log(y2[i]) - middle);
    [r, g, b].forEach((v, j) => { whiten[j][i] = 0.4 * (1 - white) * warmth[j][i] - white * Math.max(part, 0.7) * adds * Math.log(v); });
  }

  // Straight-on light doesn't pick out blotches. Broader than a pore and
  // narrower than a feature, they're eased; real texture stays.
  const T10 = near(lg, skins, w, h, R * 0.1);
  const texture = near(lg, skins, w, h, Math.max(0.6, R * 0.024));
  const calm = 0.26 + 0.4 * dimmer;
  const blotch = each(n, (i) => { const t = texture[i] - T10[i]; return -calm * t * Math.exp(-((t / 0.2) ** 2)) * (t < 0 ? 1.15 : 0.7) * s[i] * (0.4 + 0.6 * ease(0.1, 0.6, byHead[i])) + filled[i]; });

  // The shape of the light: strongest on what faces the camera.
  const shape = each(n2, (i) => Math.log(1 + (0.14 - 0.42 * (1 - front[i])) * (0.35 + 0.65 * adds)));
  // And the shine. Hit by a flash, a face goes from plain skin to a soft gleam to
  // a few bright points, with no hard edge anywhere: so its own lights, from the
  // middle up, are drawn out to where the look has them. Fingers don't shine, and
  // arms less in a photo that was really dark, where it would be mostly noise.
  const byFace = blur(head, w, h, R * 0.5);
  const [formed, width, facingUs] = [shape, broad, front].map((f) => enlarge(f, w2, h2, w, h));
  const lights = each(n, (i) => texture[i] + blotch[i] - filled[i] + gs[i] + formed[i] - aim[i] + 0.3 * spec[i]);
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
  // The flash itself, mirrored in the skin: small, bright and white, with an
  // edge to it. On a face it's where every flash photo has it (SHINES), once
  // lib/faces.js has found the eyes, nose and mouth. On a shoulder or an arm, or
  // a face from the side, it's what already stands out a little from the skin
  // round it. Each is a small bright core that fades a long way out, the way
  // light comes off skin, and as strong as the face's own shape makes it there.
  const bump = each(n, (i) => texture[i] + blotch[i] - filled[i] + gs[i] - aim[i]);
  const rise = near(bump, skins, w, h, faceWide * 0.34);
  const relief = each(n, (i) => clamp(bump[i] - rise[i], -0.4, 0.5));
  const [broadRelief, limbs] = [faceWide * 0.09, R * 0.16].map((k) => near(relief, skins, w, h, Math.max(1, k)));
  const score = each(n, (i) => limbs[i] + 0.1 * facingUs[i] ** 5);
  const wideOf = (f) => near(f, skins, w, h, faceWide * 0.9);
  const [usualScore, spreadOf] = [wideOf(score), wideOf(score.map((v) => v * v))];
  const glint = each(n, (i) => {
    const dev = Math.sqrt(Math.max(spreadOf[i] - usualScore[i] ** 2, 4e-4));
    const own = ease(0.6, 3, (score[i] - usualScore[i]) / dev) ** 1.5;
    return own * ease(0.55, 0.9, facingUs[i]) * (0.6 * onFace[i] + (1 - onFace[i]) * 0.4 * width[i] * (1 - 0.6 * dimmer));
  });
  const people = findFaces({ light: lg, face: each(n, (i) => (maps.head[i] > 0.5 ? clamp(maps.skin[i]) * m[i] : 0)) }, w, h);
  for (const f of people) {
    if (f.sure <= 0) continue;
    const [cos, sin] = [Math.cos(f.turn) / f.d, Math.sin(f.turn) / f.d];
    const far = f.d * 2.1;
    for (let y = Math.max(0, Math.floor(f.y - far)); y < Math.min(h, f.y + far); y++) for (let x = Math.max(0, Math.floor(f.x - far)); x < Math.min(w, f.x + far); x++) {
      const i = y * w + x;
      if (s[i] < 0.05) continue;
      const u = (x - f.x) * cos + (y - f.y) * sin;
      const v = (y - f.y) * cos - (x - f.x) * sin;
      if (v > 1.9 || v < -1.3 || Math.abs(u) > 1.25) continue;
      let here = 0;
      for (const [su, sv, t, ru, rv, tilt, strong] of SHINES) {
        const [du, dv] = [u - su * (1 - 0.18 * Math.abs(f.yaw)) - t * f.yaw * 0.42, v - sv];
        const [c, d] = [Math.cos(tilt), Math.sin(tilt)];
        const q = ((du * c + dv * d) / ru) ** 2 + ((dv * c - du * d) / rv) ** 2;
        // (The cheek that's turned away hardly shows one.)
        const seen = strong * (su ? clamp(1 + 0.9 * Math.sign(su) * -f.yaw * 1.1, 0.25, 1) : 1);
        here += seen / (1 + 3.2 * q) ** 2;
      }
      glint[i] += (Math.min(1.2, here) * clamp(0.45 + 3.2 * broadRelief[i], 0.12, 1) - glint[i]) * f.sure;
    }
  }
  const teeth = enlarge(tones.whiter, w2, h2, w, h);
  for (let i = 0; i < n; i++) glint[i] *= adds * s[i] * (1 - teeth[i]);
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
    dark: ease(4, 9, times), // how much of a nearly black photo it was
    edge,
    // Where the outline starts to count. The more they're lit and the room isn't,
    // the more its faintest edge would show, as a pale ring round them.
    from: 0.18 * ease(4, 14, times / bg),
    // For every pixel, from soft maps: light on skin, hair and clothes; how
    // bright plain skin, hair and everything is about here; the shape of the
    // light; its colour; skin's own colour about here; and the light's colour on clothes.
    soft: weave([gs2, ...[gh, gc].map(half), level, half(hairClose), half(allClose), shape, ...warmth, red, blue, ...whiten], w2, h2),
    // And from finer ones: who's what (as a line on the photo's own grey, so it
    // follows every edge), blotches, shine, and where the outline needs a second look.
    fine: weave([...settled.flatMap(({ a, b }) => [a, b]), blotch, shine, edge.line, edge.zone, glint, onFace], w, h),
    // How far apart eyes are, as a share of the photo's long side: pores go by it.
    eyes: (people.length ? rank(Float32Array.from(people, (f) => f.d), 0.5) : faceWide * 1.1) / S,
    // (`plain` is skin without its brows, eyes and lips.)
    small: { face: half(onFace), m: half(m), s: s2, hair: half(hair), blotch: half(blotch), shine: half(shine), plain: half(each(n, (i) => s[i] * (1 - ease(0.12, 0.4, about[i] - fineLight[i])))) },
    even: 0.34 * adds - 0.4 * dimmer, // how far the darks of a face draw in
    strands: [0.42, 0.28].map((v) => v - 0.6 * dimmer), // and strands of hair: a dark photo's are flat, and stand out more by flash
    tone: {
      was,
      light: Math.max(lightness(lit), Math.min(60, lightness((Math.exp(middle) * 0.92) / Math.max(whites, 0.02)))),
      cast: skin > 60 ? ease(0.15, 0.6, odd / skin) : 0,
      gold: 44.5 + 8 * dusky, // the hue skin settles at: rosy on fair people, golden on dark-haired ones
      rich: 1.1 - 0.14 * day, // skin has more colour by flash than by day
    },
  };
}
