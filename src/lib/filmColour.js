// The print: what every colour in a Rolls photo becomes (lib/flash.js does the
// light first). Like film from a compact camera: real blacks, punchy mid-tones,
// highlights that roll off to a warm white, and rich colour, with skin kept to
// a natural hue and only so much of it. It's one print for the whole photo,
// people and all, so nothing in it looks stuck on.
//
// `printColour` says what one colour becomes. It's too slow to ask for every
// pixel, so `printTable` asks once for a cube of colours and `print` reads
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
// The brightest stored value a print is asked about: past 1 is light the exposure pushed over.
const WIDEST = 1.3;
// The print's contrast, for a dim room or night, and for daylight, which keeps a little more shadow.
const NIGHT = curve([[0, 0], [0.05, 0.024], [0.12, 0.08], [0.22, 0.181], [0.35, 0.333], [0.5, 0.518], [0.65, 0.695], [0.8, 0.852], [0.92, 0.938], [1.05, 0.982], [1.3, 1]]);
const DAY = curve([[0, 0.022], [0.05, 0.056], [0.12, 0.112], [0.22, 0.203], [0.35, 0.342], [0.5, 0.515], [0.65, 0.68], [0.8, 0.838], [0.92, 0.932], [1.05, 0.98], [1.3, 1]]);
const over = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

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


/**
 * What one colour becomes in the print: red, green, blue as stored (up to
 * WIDEST), and a stored colour out. `behind` is for what's behind people: a
 * compact's daylight has paler skies and quieter greens than a phone's.
 */
export function printColour(r, g, b, day = 0, behind = false) {
  const f = (v) => NIGHT(Math.min(v, WIDEST)) + (DAY(Math.min(v, WIDEST)) - NIGHT(Math.min(v, WIDEST))) * day;
  const lin = [r, g, b].map(over);
  const y = luma(...lin);
  // Mostly the curve on each colour by itself, which is what makes film's
  // colours rich and its highlights hot, and partly on brightness, which keeps hues.
  const to = toLinear(clamp(f(y <= 0.0031308 ? y * 12.92 : 1.055 * y ** (1 / 2.4) - 0.055)));
  const mixed = [r, g, b].map((v, i) => clamp(0.6 * toLinear(clamp(f(v))) + (0.4 * lin[i] * to) / Math.max(y, 1e-5)));
  const [T0, A0, B0] = toOklab(...mixed);
  let T = T0;
  let C = Math.hypot(A0, B0);
  let h = hueOf(A0, B0);
  // Skin's part of the wheel: ruddy or sallow leans to a warm middle.
  const skin = nearHue(h, 48, 32) * ease(0.02, 0.05, C) * (1 - ease(0.115, 0.165, C)) * ease(0.2, 0.4, T);
  h += skin * 0.12 * clamp(47 - h, -14, 24);
  // And it's only so colourful: past that it looks like a fake tan.
  const most = 0.112 - 0.026 * ease(0.58, 0.78, T) - 0.036 * ease(0.78, 0.97, T);
  const tan = nearHue(h, 56, 20) * (1 - ease(0.17, 0.215, C));
  if (C > most) C = most + (C - most) * (1 - 0.65 * tan);
  // More colour, most where there's a moderate amount, none where it's grey.
  C *= 1 + 0.2 * ease(0.015, 0.06, C) * (1 - ease(0.14, 0.26, C)) * (1 - 0.6 * skin) * ease(0.05, 0.25, T) * (1 - 0.6 * ease(0.86, 0.99, T));
  // Reds deep and clean, greens a touch deeper and drier.
  const red = nearHue(h, 22, 20) * ease(0.1, 0.18, C);
  C *= 1 + (0.08 + 0.1 * day) * red;
  T -= 0.02 * red;
  h += 4 * day * red;
  const green = nearHue(h, 138, 32) * ease(0.03, 0.08, C);
  T -= 0.05 * green * ease(0.1, 0.4, T) * (1 - day);
  h -= 4 * green * (1 - day);
  let cream = 0;
  if (behind) {
    cream = day * ease(0.74, 0.92, T) * (1 - ease(0.025, 0.06, C)); // clouds and white walls
    // A golden sky, at dusk, is more orange than yellow.
    h -= 9 * ease(0.05, 0.3, day) * (1 - ease(0.4, 0.8, day)) * nearHue(h, 88, 24) * ease(0.02, 0.05, C) * ease(0.6, 0.78, T);
    C *= 1 - (0.16 + 0.1 * day) * green;
    T += 0.3 * day * green * Math.min(0, 0.46 - T);
    const blue = day * nearHue(h, 255, 45) * ease(0.02, 0.06, C);
    C *= 1 - 0.42 * blue;
  }
  // Whites a touch creamy, shadows left neutral.
  const high = ease(0.55, 0.95, T) * (1 - 0.6 * ease(0.96, 1, T));
  const mids = ease(0.25, 0.55, T) * (1 - high) * (1 - skin);
  const A = C * Math.cos(h * DEG) + 0.002 * high + 0.002 * mids + 0.004 * cream;
  const B = C * Math.sin(h * DEG) + 0.009 * high + (0.004 + 0.002 * (1 - day)) * mids + 0.026 * cream;
  // A colour a screen can't show loses colour, not its hue or brightness.
  const fits = (rgb) => Math.min(...rgb) >= -1e-4 && Math.max(...rgb) <= 1.0001;
  let out = fromOklab(T, A, B);
  if (!fits(out)) {
    let [lo, hi] = [0, 1];
    for (let i = 0; i < 9; i++) { const k = (lo + hi) / 2; if (fits(fromOklab(T, A * k, B * k))) lo = k; else hi = k; }
    out = fromOklab(T, A * lo * 0.98, B * lo * 0.98);
  }
  return out.map(toSrgb);
}

const N = 33;
const made = new Map();
/** `printColour` for every pixel, looked up: an N-step cube of red, green and blue. Kept once it's made. */
export function printTable(day = 0, behind = false) {
  const key = `${day}${behind}`;
  if (made.has(key)) return made.get(key);
  const t = new Float32Array(N * N * N * 3);
  const at = (k) => (k / (N - 1)) * WIDEST;
  let i = 0;
  for (let r = 0; r < N; r++) for (let g = 0; g < N; g++) for (let b = 0; b < N; b++) { const o = printColour(at(r), at(g), at(b), day, behind); t[i++] = o[0]; t[i++] = o[1]; t[i++] = o[2]; }
  made.set(key, t);
  return t;
}
/** A table's colour for r, g, b as stored (0 to WIDEST) into `out`, reading between its steps (tetrahedral). */
export function print(t, r, g, b, out) {
  const k = (N - 1) / WIDEST;
  const fr = Math.min(r * k, N - 1);
  const fg = Math.min(g * k, N - 1);
  const fb = Math.min(b * k, N - 1);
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
  for (let c = 0; c < 3; c++) out[c] = w0 * t[at + c] + w1 * t[p + c] + w2 * t[q + c] + w3 * t[far + c];
}

// `toLinear` for each byte, and light back to a stored value, looked up (finer in the dark, where eyes are).
const bytes = Float32Array.from({ length: 256 }, (_, i) => toLinear(i / 255));
/** Light from a stored byte. */
export { bytes as byteToLight };
const STEPS = 8191;
const lights = Float32Array.from({ length: STEPS + 2 }, (_, i) => { const y = (2 * i / STEPS) ** 2; return y <= 0.0031308 ? y * 12.92 : 1.055 * y ** (1 / 2.4) - 0.055; });
/** A stored value from light, going past 1 where it's too bright for a screen. */
export const stored = (y) => {
  const at = y <= 0 ? 0 : y >= 4 ? STEPS : (Math.sqrt(y) / 2) * STEPS;
  const i = at | 0;
  return lights[i] + (lights[i + 1] - lights[i]) * (at - i);
};
