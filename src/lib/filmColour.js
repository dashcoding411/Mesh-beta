// The colour half of the Rolls look (lib/flash.js does the light). Like film
// from a compact camera: a contrast curve on each colour by itself, skin as
// colourful as its brightness calls for with each person's own colour kept,
// pale creamy skies, and shadows a touch warm. The numbers come from measuring
// before-and-after pairs of the look.
//
// `developColour` says what one colour becomes. It's too slow to ask for every
// pixel, so `colourTable` asks once for a cube of colours and `look` reads
// between them.

import { clamp, ease } from "./filters";

export const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const toSrgb = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
export const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
export const DEG = Math.PI / 180;
/** A colour's hue, in degrees, from how red-green and yellow-blue it is. */
export const hueOf = (a, b) => Math.atan2(b, a) / DEG;
/** How near a hue (degrees) is to `centre`: 1 there, falling away smoothly. */
export const nearHue = (h, centre, width) => { const d = ((((h - centre) % 360) + 540) % 360 - 180) / width; return Math.exp(-d * d); };

// A smooth curve through points that never dips where they don't (monotone
// cubic, Fritsch-Carlson), like dragging points on a photo editor's curve.
function curve(points) {
  const n = points.length;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const d = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  const m = [d[0]];
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  m.push(d[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const k = a * a + b * b;
    if (k > 9) { const t = 3 / Math.sqrt(k); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (x) => {
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = clamp((x - xs[i]) / h);
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}
/** The camera's contrast, on each colour by itself, so bright light goes hot rather than pale. */
export const CAMERA = curve([[0, 0.012], [0.06, 0.04], [0.15, 0.112], [0.3, 0.272], [0.45, 0.45], [0.6, 0.628], [0.75, 0.795], [0.88, 0.915], [1, 0.985]]);
// The room keeps more of its shadows.
const ROOM = curve([[0, 0.02], [0.06, 0.055], [0.15, 0.135], [0.3, 0.284], [0.45, 0.448], [0.6, 0.62], [0.75, 0.782], [0.88, 0.902], [1, 0.98]]);
// How colourful lit skin is at each lightness: most in the mid-tones, fading as it goes bright.
const SKIN_COLOUR = curve([[0, 4], [0.15, 16], [0.25, 25], [0.35, 34], [0.45, 41], [0.55, 44], [0.65, 40], [0.75, 28], [0.85, 15], [1, 4]]);

// CIE Lab, for skin (what the look was measured in), and Oklab, for the rest.
const f3 = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
const g3 = (t) => (t > 0.206893 ? t * t * t : (t - 16 / 116) / 7.787);
/** Linear red, green, blue to CIE L*a*b*. */
export function toLab(r, g, b) {
  const x = f3((0.412453 * r + 0.35758 * g + 0.180423 * b) / 0.950456);
  const y = f3(0.212671 * r + 0.71516 * g + 0.072169 * b);
  const z = f3((0.019334 * r + 0.119193 * g + 0.950227 * b) / 1.088754);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export function fromLab(L, a, b) {
  const y = (L + 16) / 116;
  const X = g3(y + a / 500) * 0.950456;
  const Y = g3(y);
  const Z = g3(y - b / 200) * 1.088754;
  return [3.240479 * X - 1.53715 * Y - 0.498535 * Z, -0.969256 * X + 1.875991 * Y + 0.041556 * Z, 0.055648 * X - 0.204043 * Y + 1.057311 * Z];
}
/** How light a brightness looks (L*, 0 to 100), and back. */
export const lightness = (y) => 116 * Math.cbrt(y) - 16;
export const luminance = (L) => ((L + 16) / 116) ** 3;
/** Linear red, green, blue to Oklab. */
export function toOklab(r, g, b) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromOklab(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

// Skin: more colour or less for how bright it is, and a nudge toward a warm hue.
function skinColour(L, a, d, tone) {
  const C = Math.hypot(a, d);
  const h = hueOf(a, d);
  // Skin still blue or purple from the room's light goes to plain skin.
  const cold = ease(18, 46, 44 - h);
  let rel = clamp(C / Math.max(tone.chroma, 8), 0.35, 1.5);
  rel += (Math.min(rel, 1) - rel) * cold;
  const full = SKIN_COLOUR(clamp(L / 100)) * (tone.rich ?? 1);
  let want = full;
  want += (Math.min(want, 33) - want) * cold;
  want *= rel ** 0.55; // each person's own colour, mostly kept
  const strength = 0.7 * ease(32, 57, tone.light) * (1 - 0.6 * ease(60, 72, tone.was ?? 0));
  // (A bright patch that's this warm is sun on them, not a shine.)
  const sun = ease(66, 82, L);
  let to = C + (want - C) * Math.max(strength * (C > want ? 1.35 - 0.95 * sun : 1), 0.85 * cold);
  const most = 0.98 * full + 2 + 8 * sun; // past this it looks painted on
  if (to > most) to = most + (to - most) * (1 - 0.7 * ease(32, 57, tone.light));
  // Lips and cheeks stay pinker than the rest.
  // And bright skin is rosier, not yellower.
  const turn = h + 0.62 * clamp((tone.gold ?? 46.5) - tone.hue, -18, 20) + 0.3 * clamp(43 - h, 0, 18) + 0.9 * clamp(24 - h, 0, 160) + 0.35 * clamp(49 - h, -16, 0) + 0.7 * clamp(63 - h, -90, 0) - 5 * ease(62, 78, L);
  const live = ease(clamp(0.3 * tone.chroma, 3, 9), clamp(0.75 * tone.chroma, 10, 20), C); // not the whites of eyes, or teeth
  const [x, y] = [to * Math.cos(turn * DEG), to * Math.sin(turn * DEG)];
  return fromLab(L, a + (x - a) * live, d + (y - d) * live);
}

/**
 * What one colour in the photo becomes once it's lit: r, g, b in (0 to 1, as
 * stored) and out. `what` is "skin", "hair", "clothes", "room" or "sky". For
 * people, `tone` is the skin in this photo: `hue` (degrees) and `chroma` in the
 * middle of it, how `light` the flash leaves it, how light it `was`, whether
 * there's a blue `sky`, and how much of a coloured `cast` the room's light had.
 * For the room it's how much of a `night` or indoor photo this is.
 */
export function developColour(what, r, g, b, tone = { hue: 48, chroma: 30, light: 57 }) {
  const person = what === "skin" || what === "hair" || what === "clothes";
  let lin = [r, g, b].map((v) => toLinear(clamp((person ? CAMERA : ROOM)(clamp(v)))));
  if (what === "skin") lin = skinColour(...toLab(...lin), tone);
  else if (person) {
    const [L, a, d] = toLab(...lin);
    let C = Math.hypot(a, d);
    let h = hueOf(a, d);
    const warm = nearHue(h, 48, 42) * ease(3, 9, C);
    const rich = clamp(SKIN_COLOUR(0.5) / Math.max(tone.chroma, 8), 1, 1.45) - 1;
    const pale = 1 - ease(25, 50, C);
    C *= 1 + rich * 0.4 * warm * pale + 0.14 * (1 - warm) * pale;
    if (what === "hair") {
      h += 0.5 * clamp(60 - h, -20, 34) * warm;
      C *= 0.75 + 0.25 * ease(8, 30, L);
      const most = 0.78 * SKIN_COLOUR(clamp(L / 100)) + 4;
      if (C > most) C = most + (C - most) * (1 - 0.75 * warm);
    }
    lin = fromLab(L, C * Math.cos(h * DEG), C * Math.sin(h * DEG));
  }
  let [T, A, B] = toOklab(...lin.map((v) => clamp(v)));
  if (what === "hair" || what === "clothes") {
    // Blue on hair is the light's or the sky's; on clothes, only what coloured light adds.
    const C = Math.hypot(A, B);
    const blue = nearHue(hueOf(A, B), 275, 55);
    const cast = tone.cast ?? 0;
    const k = 1 - blue * (what === "hair" ? 0.8 * Math.max(cast, 1 - (tone.sky ? ease(0.13, 0.18, C) : ease(0.05, 0.09, C))) : 0.25 * cast);
    A *= k;
    B *= k;
  }
  if (what === "sky") {
    A = A * 0.2;
    B = B * 0.18 + 0.009;
    T += 0.42 * ease(0.7, 0.9, T) * (1 - T);
  }
  if (!person || what === "clothes") {
    // Film's reds: tulips, a red door or a neon sign go vivid and a touch
    // orange, and hold their light when the rest goes dark.
    const C = Math.hypot(A, B);
    const h = hueOf(A, B);
    const red = nearHue(h, 14, 26) * ease(0.07, 0.15, C) * (person ? 0.6 : 1);
    const [c, t] = [C * (1 + 0.26 * red), (h + 11 * red) * DEG];
    A = c * Math.cos(t);
    B = c * Math.sin(t);
    T += 0.085 * red * ease(0.15, 0.4, T);
  }
  if (!person) {
    const C = Math.hypot(A, B);
    const h = hueOf(A, B);
    const green = nearHue(h, 135, 30) * ease(0.02, 0.06, C);
    const [c, t] = [C * (1 - 0.14 * green), (h + 1.5 * green) * DEG];
    A = c * Math.cos(t);
    B = c * Math.sin(t);
    T -= 0.17 * green * T * (1 - T);
    // Lamps and the walls they light go golden.
    const lamp = what === "room" ? (tone.night ?? 0) * ease(0.5, 0.85, T) * (1 - ease(0.94, 1, T)) * (1 - nearHue(h, 260, 60) * ease(0.02, 0.06, C)) * (1 - 0.7 * ease(0.07, 0.13, C)) : 0;
    A += 0.007 * lamp;
    B += 0.022 * lamp;
  }
  // Creamy highlights, and shadows left as they are: black stays black, and
  // blue hills at night stay blue.
  const tint = (what === "skin" ? 0.15 : person ? 0.55 : 1) * ease(0, 0.1, T);
  const high = ease(0.6, 0.95, T) * (1 - 0.45 * ease(0.95, 1, T));
  const mids = ease(0.3, 0.6, T) * (1 - high);
  A += tint * (0.006 * mids + 0.005 * high);
  B += tint * (0.008 * mids + 0.012 * high);
  // A colour a screen can't show loses colour, not its hue or brightness.
  const fits = (rgb) => Math.min(...rgb) >= -1e-4 && Math.max(...rgb) <= 1.0001;
  let out = fromOklab(T, A, B);
  if (!fits(out)) {
    let [lo, hi] = [0, 1];
    for (let i = 0; i < 9; i++) { const k = (lo + hi) / 2; if (fits(fromOklab(T, A * k, B * k))) lo = k; else hi = k; }
    out = fromOklab(T, A * lo * 0.97, B * lo * 0.97);
  }
  return out.map(toSrgb);
}

const N = 29;
/** `developColour` for every pixel, looked up: an N-step cube of red, green and blue. */
export function colourTable(what, tone) {
  const t = new Float32Array(N * N * N * 3);
  let i = 0;
  for (let r = 0; r < N; r++) for (let g = 0; g < N; g++) for (let b = 0; b < N; b++) {
    const o = developColour(what, r / (N - 1), g / (N - 1), b / (N - 1), tone);
    t[i++] = o[0]; t[i++] = o[1]; t[i++] = o[2];
  }
  return t;
}
const made = new Map();
const kept = (key, make) => { if (!made.has(key)) made.set(key, make()); return made.get(key); };
/** The room's two tables, for how much of a `night` or indoor photo it is, 0 to 1. Kept once they're made. */
export function roomTables(night = 0) {
  const step = Math.round(night * 4) / 4;
  return { room: kept(step, () => colourTable("room", { night: step })), sky: kept("sky", () => colourTable("sky")) };
}

/** Adds `share` of a table's colour for r, g, b (0 to 1) to `out`, reading between its steps (tetrahedral). */
export function look(t, r, g, b, share, out) {
  const fr = r * (N - 1);
  const fg = g * (N - 1);
  const fb = b * (N - 1);
  const ir = Math.min(N - 2, fr | 0);
  const ig = Math.min(N - 2, fg | 0);
  const ib = Math.min(N - 2, fb | 0);
  const x = fr - ir;
  const y = fg - ig;
  const z = fb - ib;
  const at = ((ir * N + ig) * N + ib) * 3;
  const R = N * N * 3;
  const G = N * 3;
  const far = at + R + G + 3;
  let p; let q; let w0; let w1; let w2; let w3;
  if (x >= y) {
    if (y >= z) { p = at + R; q = p + G; w0 = 1 - x; w1 = x - y; w2 = y - z; w3 = z; }
    else if (x >= z) { p = at + R; q = p + 3; w0 = 1 - x; w1 = x - z; w2 = z - y; w3 = y; }
    else { p = at + 3; q = p + R; w0 = 1 - z; w1 = z - x; w2 = x - y; w3 = y; }
  } else if (z >= y) { p = at + 3; q = p + G; w0 = 1 - z; w1 = z - y; w2 = y - x; w3 = x; }
  else if (z >= x) { p = at + G; q = p + 3; w0 = 1 - y; w1 = y - z; w2 = z - x; w3 = x; }
  else { p = at + G; q = p + R; w0 = 1 - y; w1 = y - x; w2 = x - z; w3 = z; }
  w0 *= share; w1 *= share; w2 *= share; w3 *= share;
  out[0] += w0 * t[at] + w1 * t[p] + w2 * t[q] + w3 * t[far];
  out[1] += w0 * t[at + 1] + w1 * t[p + 1] + w2 * t[q + 1] + w3 * t[far + 1];
  out[2] += w0 * t[at + 2] + w1 * t[p + 2] + w2 * t[q + 2] + w3 * t[far + 2];
}

// `toLinear` and `toSrgb`, looked up. The one from light is finer in the dark, where eyes are.
const STEPS = 8191;
const bytes = new Float32Array(256);
const linears = new Float32Array(STEPS + 1);
const stores = new Float32Array(STEPS + 1);
for (let i = 0; i < 256; i++) bytes[i] = toLinear(i / 255);
for (let i = 0; i <= STEPS; i++) { linears[i] = toLinear(i / STEPS); stores[i] = toSrgb((i / STEPS) ** 2); }
/** Light from a stored byte. */
export { bytes as byteToLight };
/** Light from a stored value, 0 to 1. */
export const toLight = (v) => linears[(clamp(v) * STEPS + 0.5) | 0];
/** A stored value, 0 to 1, from light. */
export const fromLight = (v) => stores[v <= 0 ? 0 : v >= 1 ? STEPS : (Math.sqrt(v) * STEPS + 0.5) | 0];
