// What kind of scene a Rolls photo is, and the colours to print it in. The look
// treats a sunny field, a garden in the shade and a dim restaurant differently:
// clouds go cream, a night out goes dark and warm. recipes.js has what it
// does to each colour in nine kinds of scene. This says how much a photo is
// like each, from a few plain measurements of what's behind people, and mixes
// their recipes to match, so there's never a jump between two alike photos.

import { ease, clamp } from "./filters";
import { DEG, fromLab, hueOf, luma, luminance, nearHue, TABLE, toLab, toLinear, toOklab, toSrgb, WIDEST } from "./filmColour";
import { RECIPES, STEPS } from "./recipes";

/**
 * What's behind people, measured: `day`, how much of a daylight scene it is (0 a
 * dim room or night, 1 full day), `mid`, how light the middle of it is (0 to
 * 100), `land`, the same without the sky, `sky`, `glare` and `warm`, how much of it is
 * blue sky, blown out, or lit by warm lamps, `blue`, how deep a blue the sky is,
 * and `gold`, how yellow it all is.
 * `rgb` is the photo as stored, and `back` how much of each pixel is a person.
 */
export function lookBehind([r, g, b], back) {
  let [n, skies, greens, light, sky, glare, warm] = [0, 0, 0, 0, 0, 0, 0];
  const [Ls, land, golds, blues] = [[], [], [], []];
  for (let i = 0; i < r.length; i += 5) {
    if (back && back[i] > 0.05) continue;
    const lin = [toLinear(r[i]), toLinear(g[i]), toLinear(b[i])];
    const [T, A, B] = toOklab(...lin);
    const C = Math.hypot(A, B);
    const h = hueOf(A, B);
    // (Lavender isn't a sky's blue: that's a wall with a party light on it.)
    skies += nearHue(h, 252, h > -108 && h < 72 ? 20 : 45) * (ease(0.02, 0.06, C) * ease(0.5, 0.72, T) * (1 - ease(0.17, 0.24, C)) + 0.6 * ease(0.008, 0.02, C) * (1 - ease(0.02, 0.05, C)) * ease(0.78, 0.9, T));
    greens += nearHue(h, 130, 30) * ease(0.04, 0.08, C) * ease(0.25, 0.45, T);
    const [L, a2, b2] = toLab(...lin);
    const [c, hue] = [Math.hypot(a2, b2), hueOf(a2, b2)];
    const blue = L > 45 && hue < -50 && hue > -140 && c > 8;
    n++;
    light += L;
    sky += blue ? 1 : 0;
    glare += L > 94 ? 1 : 0;
    warm += hue > 40 && hue < 95 && c > 18 ? 1 : 0;
    Ls.push(L);
    golds.push(b2);
    if (blue) blues.push(c);
    else if (L < 88) land.push(L);
  }
  if (n < 30) return { day: 0.5, mid: 45, land: 45, sky: 0, glare: 0, warm: 0, blue: 0, gold: 6 };
  const middle = (v) => v.sort((p, q) => p - q)[v.length >> 1];
  const mid = middle(Ls);
  return { day: Math.max(0.3 * ease(52, 68, light / n), ease(0.1, 0.3, (skies + greens) / n)), mid, land: land.length > 20 ? middle(land) : mid, sky: sky / n, glare: glare / n, warm: warm / n, blue: blues.length > 20 ? middle(blues) : 0, gold: middle(golds) };
}

// How light the middle of each recipe's own scene was, so another photo can be
// exposed to suit it: by day that's the land's, not the sky's.
const MIDDLES = { field: 54.7, clearDay: 54.7, shade: 32.3, intoSun: 39, dusk: 72.9, dark: 21.6, wall: 56.7, room: 36.5, nightOut: 46 };
const BY_LAND = new Set(["field", "clearDay", "shade", "intoSun"]);

/** How much of each recipe a photo gets, adding up to 1. `skin` is how light people's skin is in it, 0 to 100. */
export function mixFor({ day, mid, land, sky, glare, warm, blue, gold }, skin = 48) {
  const out = ease(0.35, 0.8, day);
  const inside = 1 - out;
  const into = ease(0.3, 0.55, sky) * ease(0.02, 0.05, glare);
  const sunny = ease(38, 52, land);
  const clear = ease(22, 32, blue);
  const bright = ease(64, 74, mid) * ease(0.04, 0.09, warm) * (1 - ease(0.2, 0.4, warm)); // a sunset, not a shop front lit up at night
  const dark = (1 - bright) * (1 - ease(18, 34, mid));
  const rooms = inside * (1 - bright - dark);
  const nightOut = ease(0.2, 0.42, warm) * (1 - ease(30, 46, skin)); // warm lamps, and faces hardly lit by them
  const wall = 0.3 + 0.7 * Math.max(ease(7, 14, gold), ease(40, 54, mid));
  return {
    field: out * (1 - into) * sunny * (1 - clear), clearDay: out * (1 - into) * sunny * clear, shade: out * (1 - into) * (1 - sunny), intoSun: out * into,
    dusk: inside * bright, dark: inside * dark,
    nightOut: rooms * nightOut, wall: rooms * (1 - nightOut) * wall, room: rooms * (1 - nightOut) * (1 - wall),
  };
}

// In some kinds of scene the look leaves a fair face pink, in others golden.
const PINK = { field: 0, clearDay: 0, wall: 0, nightOut: 0, shade: 1, dusk: 0.9, dark: 0.8, room: 0.8, intoSun: 0.6 };
/** How pink a fair face comes out, 0 to 1, for what `mixFor` gave. */
export const pinkIn = (mix) => Object.entries(mix).reduce((sum, [name, share]) => sum + share * PINK[name], 0);

const opened = new Map();
function open(name) {
  if (!opened.has(name)) opened.set(name, Uint8Array.from(atob(RECIPES[name]), (c) => c.charCodeAt(0)));
  return opened.get(name);
}
// One recipe's colour for r, g, b as stored, 0 to 1, times `share`, added to `out`.
function add(t, share, r, g, b, out) {
  const [fr, fg, fb] = [r, g, b].map((v) => clamp(v) * (STEPS - 1));
  const [ir, ig, ib] = [fr, fg, fb].map((v) => Math.min(STEPS - 2, v | 0));
  for (let k = 0; k < 8; k++) {
    const [p, q, s] = [k & 1, (k >> 1) & 1, k >> 2];
    const w = share * (p ? fr - ir : 1 - fr + ir) * (q ? fg - ig : 1 - fg + ig) * (s ? fb - ib : 1 - fb + ib);
    if (w <= 0) continue;
    const at = (((ir + p) * STEPS + ig + q) * STEPS + ib + s) * 3;
    for (let c = 0; c < 3; c++) out[c] += (w * t[at + c]) / 255;
  }
}

// What each recipe's own scene measured, and how far off a photo can be before that recipe isn't for it.
const OWN = {
  field: { day: 1, mid: 60, land: 54, sky: 0.24, warm: 0.06, gold: 16 }, shade: { day: 1, mid: 35, land: 34, sky: 0, warm: 0, gold: 19 },
  intoSun: { day: 1, mid: 76, land: 44, sky: 0.6, warm: 0, gold: -11 }, dusk: { day: 0.3, mid: 73, land: 71, sky: 0, warm: 0.11, gold: 4 },
  dark: { day: 0, mid: 20, land: 18, sky: 0, warm: 0.21, gold: 1 }, wall: { day: 0, mid: 44, land: 44, sky: 0, warm: 0.16, gold: 15 },
  room: { day: 0, mid: 36, land: 36, sky: 0, warm: 0.16, gold: 6 }, nightOut: { day: 0, mid: 45, land: 43, sky: 0.04, warm: 0.4, gold: 12 },
};
const APART = { day: 0.35, mid: 12, land: 12, sky: 0.25, warm: 0.2, gold: 10 };
const alike = (name, scene) => {
  if (!OWN[name]) return 0;
  const off = Object.entries(OWN[name]).reduce((sum, [k, v]) => sum + ((scene[k] - v) / APART[k]) ** 2, 0);
  return Math.exp(-Math.max(0, off - 0.4) * 0.8);
};

const CURVE = [[0, 0], [8, 4.5], [20, 16], [40, 37.5], [60, 61], [80, 83], [92, 94.5], [100, 99]];
const BY_DAY = [[0, 0], [10, 4], [25, 14.5], [40, 32], [60, 58], [80, 83], [92, 95], [100, 99.5]]; // shade under trees and hedges goes nearly black
const along = (x, line) => { let i = 0; while (i < line.length - 2 && x > line[i + 1][0]) i++; const [p, q] = [line[i], line[i + 1]]; return p[1] + ((q[1] - p[1]) * (x - p[0])) / (q[0] - p[0]); };
/**
 * What the look does to a background whatever it is, for one colour, as light.
 * It's exposed for the flash, so the room's darker than the people in it, though
 * lamps and a bright sky stay bright. Greys stay grey: a photo is never washed
 * brown. Colours that are there get richer, and a blue sky a little more cyan,
 * as film has it, never purple.
 */
function general(r, g, b, { day, mid }) {
  const y = luma(r, g, b);
  const under = (1 - day) * (1.1 * ease(12, 48, mid) + 0.3 * ease(55, 75, mid)) + day * 0.5;
  const k = 2 ** (-under * (1 - (0.65 + 0.3 * day) * ease(0.35, 0.95, y)));
  let [L, a, b2] = toLab(r * k, g * k, b * k);
  const C = Math.hypot(a, b2);
  let h = hueOf(a, b2);
  if (h < 0) h += 360;
  L = clamp(L, 0, 100);
  L = clamp(along(L, CURVE) + (along(L, BY_DAY) - along(L, CURVE)) * day, 0, 100);
  const blue = nearHue(h, 272, 34);
  const green = nearHue(h, 135, 34) * ease(8, 20, C);
  let rich = C * (1.03 + 0.2 * ease(12, 24, C) * (1 - ease(48, 80, C)));
  rich *= 1 - 0.36 * blue * day * ease(35, 60, L); // a blue sky comes out pale, with a little cyan in it
  L += 3 * blue * day * ease(35, 60, L);
  h -= blue * (5 + 15 * day) + 4 * green + 3 * nearHue(h, 75, 25) * ease(10, 25, C);
  L -= 2.5 * green;
  a = rich * Math.cos(h * DEG) + 0.4 * ease(10, 40, L);
  b2 = rich * Math.sin(h * DEG) + 1.8 * ease(10, 45, L) * (1 - ease(85, 99, L)) * (1 - 0.7 * blue);
  // A colour a screen can't show loses colour, not its hue: just enough. (Just past it's near enough, or a lamp's yellow would go white all at once.)
  const shows = (k) => { const c = fromLab(L, a * k, b2 * k); return Math.min(...c) >= -0.02 && Math.max(...c) <= 1.06; };
  if (shows(1)) return fromLab(L, a, b2);
  let [yes, no] = [0.5, 1];
  for (let i = 0; i < 7; i++) { const k = (yes + no) / 2; if (shows(k)) yes = k; else no = k; }
  return fromLab(L, a * yes, b2 * yes);
}

/** The table that prints everything but people in a photo (`print` in filmColour.js reads it), from what `lookBehind` saw. */
export function roomTable(scene, skin) {
  const mix = Object.entries(mixFor(scene, skin)).map(([name, share]) => [name, share * alike(name, scene)]).filter(([, share]) => share > 0.01).map(([name, share]) => {
    const light = luminance(MIDDLES[name]) / luminance(BY_LAND.has(name) ? scene.land : scene.mid);
    return { name, t: open(name), share, more: Math.exp(clamp(0.5 * Math.log(light), -0.7, 0.12)) };
  });
  const rest = Math.max(0, 1 - mix.reduce((sum, { share }) => sum + share, 0));
  const out = new Float32Array(TABLE ** 3 * 3);
  const step = Array.from({ length: TABLE }, (_, i) => toLinear(Math.min(1, (i / (TABLE - 1)) * WIDEST)));
  const [colour, own] = [[0, 0, 0], [0, 0, 0]];
  let i = 0;
  for (let r = 0; r < TABLE; r++) for (let g = 0; g < TABLE; g++) for (let b = 0; b < TABLE; b++) {
    colour.fill(0);
    for (const { name, t, share, more } of mix) {
      const [R, G, B] = [step[r], step[g], step[b]].map((v) => toSrgb(v * (more + (1 - more) * v * v))); // white stays white
      own.fill(0);
      add(t, 1, R, G, B, own);
      // Into the sun, the sky's blown right out, thin cloud and all.
      const blown = name === "intoSun" ? 0.8 * ease(0.76, 0.89, Math.min(...own)) : 0;
      for (let c = 0; c < 3; c++) colour[c] += share * (own[c] + (1 - own[c]) * blown);
    }
    if (rest > 0.01) general(step[r], step[g], step[b], scene).forEach((v, c) => { colour[c] += rest * toSrgb(clamp(v)); });
    out[i++] = colour[0]; out[i++] = colour[1]; out[i++] = colour[2];
  }
  return out;
}
