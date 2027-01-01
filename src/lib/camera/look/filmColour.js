// The print: what each colour in a Rolls photo becomes, once flash.js has
// done the light. (The room behind people has its own, in scene.js.)
// - Skin and hair (`personColour`) keep whatever colours they had, and are made as
//   rich as the look has them: deep and golden in the shade, paler as they get lighter.
// - Everything else (`printColour`) prints like film from a compact camera: real
//   blacks, punchy mid-tones, highlights that roll off to a warm white.
//
// A rule like these is too slow to ask about every pixel, so it's asked once for
// a cube of colours, a table, and `print` reads between them.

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
// The brightest stored value a print is asked about: past 1 is light the exposure
// pushed over. (It's 1.28 so that one step of a table falls exactly on white.)
export const WIDEST = 1.28;
// The print's contrast, for a dim room or night, and for daylight, which keeps a little more shadow.
const NIGHT = curve([[0, 0], [0.05, 0.024], [0.12, 0.08], [0.22, 0.181], [0.35, 0.333], [0.5, 0.518], [0.65, 0.695], [0.8, 0.852], [0.92, 0.938], [1.05, 0.982], [1.3, 1]]);
const DAY = curve([[0, 0.022], [0.05, 0.056], [0.12, 0.112], [0.22, 0.203], [0.35, 0.342], [0.5, 0.515], [0.65, 0.68], [0.8, 0.838], [0.92, 0.932], [1.05, 0.98], [1.3, 1]]);
// And for clothes, which a flash hardly changes: black cloth keeps its sheen and white its folds.
const CLOTH = curve([[0, 0.012], [0.05, 0.062], [0.12, 0.134], [0.22, 0.236], [0.35, 0.363], [0.5, 0.514], [0.65, 0.66], [0.8, 0.79], [0.92, 0.878], [1.05, 0.935], [1.3, 0.98]]);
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
 * WIDEST), and a stored colour out. It's for clothes, and for a whole photo with
 * the flash off, when `people` says to look after skin too.
 */
export function printColour(r, g, b, day = 0, people = true) {
  const f = people ? (v) => NIGHT(Math.min(v, WIDEST)) + (DAY(Math.min(v, WIDEST)) - NIGHT(Math.min(v, WIDEST))) * day : (v) => CLOTH(Math.min(v, WIDEST));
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
  const skin = people ? nearHue(h, 48, 32) * ease(0.02, 0.05, C) * (1 - ease(0.115, 0.165, C)) * ease(0.2, 0.4, T) : 0;
  h += skin * 0.12 * clamp(47 - h, -14, 24);
  // And it's only so colourful: past that it looks like a fake tan.
  const most = 0.112 - 0.026 * ease(0.58, 0.78, T) - 0.036 * ease(0.78, 0.97, T);
  const tan = (people ? 1 : 0.2) * nearHue(h, 56, 20) * (1 - ease(0.17, 0.215, C)); // (an orange T-shirt's meant to be orange)
  if (C > most) C = most + (C - most) * (1 - 0.65 * tan);
  // More colour, most where there's a moderate amount, none where it's grey.
  const straw = people ? 0 : nearHue(h, 65, 30) * (1 - ease(0.11, 0.17, C)); // beige isn't meant to be orange
  C *= 1 + (0.2 - 0.3 * straw) * ease(0.015, 0.06, C) * (1 - ease(0.14, 0.26, C)) * (1 - 0.6 * skin) * ease(0.05, 0.25, T) * (1 - 0.6 * ease(0.86, 0.99, T));
  // Reds deep and clean, greens a touch deeper and drier, and denim nearer grey than a phone has it.
  const red = nearHue(h, 22, 20) * ease(0.1, 0.18, C);
  C *= 1 + (0.08 + 0.1 * day) * red;
  T -= 0.02 * red;
  h += 4 * day * red;
  // (A pink petal or a red bucket is a cleaner, warmer red in the look, not a hotter pink.)
  const pinks = people ? 0 : nearHue(h, 4, 20) * ease(0.09, 0.16, C);
  C *= 1 - 0.12 * pinks;
  h += 7 * pinks;
  const green = nearHue(h, 138, 32) * ease(0.03, 0.08, C);
  T -= 0.05 * green * ease(0.1, 0.4, T) * (1 - day);
  h -= 4 * green * (1 - day);
  // (On clothes it's gentler, so one with a brighter patch of light on it stays one blue.)
  const denim = nearHue(h, 262, 38) * (1 - ease(0.13, people ? 0.2 : 0.32, C)) * ease(0.1, 0.35, T);
  C *= 1 - (people ? 0.38 : 0.26) * denim - 0.16 * nearHue(h, 325, 32);
  h -= (people ? 10 : 6) * denim;
  if (!people && C > 0.1) C -= 0.5 * nearHue(h, 270, 45) * (C - 0.1);
  // White clothes stop short of white, so there's still cloth to see. Whites a touch creamy, shadows left neutral.
  if (people) T -= 0.32 * Math.max(0, T - 0.86);
  const high = ease(0.55, 0.95, T) * (1 - 0.6 * ease(0.96, 1, T));
  const mids = ease(0.25, 0.55, T) * (1 - high) * (1 - skin);
  const A = C * Math.cos(h * DEG) + 0.002 * high + 0.002 * mids;
  const B = C * Math.sin(h * DEG) + 0.009 * high + (0.004 + 0.002 * (1 - day)) * mids;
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
/** How many steps of each colour a table has. */
export const TABLE = N;
const made = new Map();
/** A colour rule worked out once for a cube of colours (N steps of red, green and blue, up to WIDEST), for `print` to look up. */
export function tableOf(rule) {
  const t = new Float32Array(N * N * N * 3);
  const at = (k) => (k / (N - 1)) * WIDEST;
  let i = 0;
  for (let r = 0; r < N; r++) for (let g = 0; g < N; g++) for (let b = 0; b < N; b++) { const o = rule(at(r), at(g), at(b)); t[i++] = o[0]; t[i++] = o[1]; t[i++] = o[2]; }
  return t;
}
const kept = (key, make) => { if (!made.has(key)) made.set(key, make()); return made.get(key); };
/** `printColour` as a table. Kept once it's made. */
export const printTable = (day = 0, people = true) => kept(`${day} ${people}`, () => tableOf((r, g, b) => printColour(r, g, b, day, people)));
/** A table's colour for r, g, b as stored (0 to WIDEST) into `out`, reading between its steps (tetrahedral). */
export function print(t, r, g, b, out) {
  // Brighter than that is only brighter: it doesn't change colour, as it would if one ran out before the others.
  const top = Math.max(r, g, b);
  const k = (N - 1) / Math.max(WIDEST, top);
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

// Highlights roll off, as film's do, and shadows go down to a real black.
const SKIN_TONE = curve([[0, 0], [0.04, 0.03], [0.1, 0.09], [0.2, 0.192], [0.4, 0.402], [0.6, 0.606], [0.7, 0.697], [0.82, 0.77], [0.95, 0.825], [1.08, 0.865], [1.28, 0.92]]);
const TONE = curve([[0, 0], [0.04, 0.03], [0.1, 0.09], [0.2, 0.192], [0.4, 0.402], [0.6, 0.61], [0.75, 0.76], [0.88, 0.875], [1, 0.945], [1.28, 1]]);
// Through white (0 stays 0) and from what skin is to what the look has it, and about as far apart either side of that as it was.
const towards = (v, is, to) => {
  const t = v / is;
  if (t <= 0) return v;
  if (t >= 1) {
    // What's golden already hardly gets more so. But lipstick is far redder than skin ever is, and stays it.
    const past = Math.abs(v - is);
    const skins = to + Math.sign(is) * 0.2 * Math.tanh(past / 0.2);
    return skins + (v - skins) * ease(0.3, 0.6, past);
  }
  const [s0, s1] = [1.25, clamp(is / to, 0.6, 1.4)];
  const [t2, t3] = [t * t, t * t * t];
  return to * ((t3 - 2 * t2 + t) * s0 + 3 * t2 - 2 * t3 + (t3 - t2) * s1);
};
// How rich skin's and hair's colours are by how light they come out, as the look has them: deep and golden in the shade, pinker
// where they're bright, and next to white where the flash shines off them. (Red, then yellow. Usual skin's at 57.)
const BY_LIGHT = {
  skin: [[[0, 0.95], [15, 0.98], [25, 0.99], [34, 0.99], [42, 1], [50, 1.01], [57, 1], [63, 0.98], [69, 0.925], [75, 0.83], [81, 0.7], [87, 0.53], [93, 0.32], [100, 0.065]],
    [[0, 0.9], [15, 0.94], [25, 0.99], [34, 1.08], [42, 1.1], [50, 1.06], [57, 1], [63, 0.92], [69, 0.82], [75, 0.69], [81, 0.55], [87, 0.4], [93, 0.25], [100, 0.06]]].map(curve),
  hair: [[[0, 0.8], [15, 1], [25, 1.1], [34, 1.17], [42, 1.13], [50, 1.06], [57, 1], [63, 0.9], [69, 0.81], [75, 0.68], [81, 0.52], [87, 0.34], [93, 0.22], [100, 0.05]],
    [[0, 0.4], [8, 0.55], [15, 0.75], [25, 1.04], [34, 1.15], [42, 1.11], [50, 1.08], [57, 1], [63, 0.85], [69, 0.76], [75, 0.63], [81, 0.48], [87, 0.32], [93, 0.24], [100, 0.1]]].map(curve),
};
// What colour hair is in the look by how light it comes out (a*, then b*): however somebody's hair started, all of it lies close to one of these
// two lines. Blonde and brown goes from a warm brown in the shade, never grey, through gold to cream. Black goes to the darkest brown.
const HAIR = {
  golden: [[[0, 1], [7, 4], [11, 6.9], [15, 8.1], [20, 10.6], [25, 12.7], [30, 14.2], [35, 15], [45, 15], [55, 14], [65, 12.3], [75, 8.8], [81, 5], [88, 2.8], [100, 0]],
    [[0, 1.5], [7, 5], [11, 9.2], [15, 11], [20, 15], [25, 18], [30, 21], [35, 23.5], [45, 26.5], [55, 29], [65, 27.5], [75, 24], [81, 19], [88, 13], [100, 3]]].map(curve),
  black: [[[0, 0.6], [3, 1.6], [7, 3], [11, 4], [20, 5], [30, 5.6], [45, 5], [60, 4], [80, 2], [100, 0]],
    [[0, 0.6], [3, 1.6], [7, 3], [11, 4.6], [20, 6.6], [30, 8], [45, 8.5], [60, 8], [80, 5], [100, 2]]].map(curve),
};
/**
 * What the colours of somebody's skin and hair become, once the light's right: red, green and blue as stored.
 * `red` and `yellow` are each how much their skin is now and is to be, as logs next to how bright it is, and `deep`
 * how brown it is, 0 to 1. `hair` is "black" or "golden" (blonde and brown), and goes as far as skin does.
 * `blueLit` is how plainly blue the light on them was, 0 to 1: then hair that's still blue isn't some other thing.
 */
export function personColour(r, g, b, [red, yellow], hair = null, deep = 0, blueLit = 0) {
  const lin = [r, g, b].map(over);
  const y = Math.max(luma(...lin), 1e-6);
  const p = Math.log(Math.max(lin[0] / y, 0.02));
  const q = Math.log(Math.max(lin[2] / y, 0.004));
  let [p1, q1] = [towards(p, ...red), towards(q, ...yellow)];
  // Lips are as red as skin or redder, but not as yellow, and stay pink beside golden skin.
  const lips = hair ? 0 : ease(0.18, 0.5, p / red[0] - q / yellow[0]) * ease(0.3, 0.55, p);
  q1 += 0.75 * lips * (q * (0.6 + 0.4 * (yellow[1] / yellow[0])) - q1);
  if (hair) {
    // Hair goes as much more golden as skin does, but black hair only a little, and grey not at all.
    const grey = 1 - ease(0.08, 0.3, Math.hypot(p, 0.6 * q));
    const much = hair === "golden" ? 0.9 : 0.3 * (1 - grey * ease(0.02, 0.12, y));
    [p1, q1] = [p + (red[1] - red[0] + 0.05) * much * (1 - ease(0.4, 0.75, p)), q + (yellow[1] - yellow[0]) * much * (1 - ease(-0.75, -1.35, q))];
    p1 = Math.min(p1, Math.max(p, -q1 / 1.5)); // golden or brown, and never pink
    if (hair === "black") q1 = Math.min(q1, 0.5 * Math.max(0, q1) + Math.min(0, q1)); // (a little of a blue light stays on it)
  }
  const to = toLinear(clamp((hair ? TONE : SKIN_TONE)(Math.min(stored1(y), WIDEST))));
  // (Brown skin's as rich already in the light as it is in the shade, and paler where it's brightest.)
  const [redder, yellower] = BY_LIGHT[hair ? "hair" : "skin"].map((f) => { const v = f(clamp(to < 0.008856 ? 903.3 * to : lightness(to), 0, 100)); return v > 1 ? 1 + (v - 1) * (hair === "black" ? 0 : 1 - deep) : v - 0.35 * deep * (1 - v); });
  [p1, q1] = [p1 * redder, q1 * yellower];
  let [R, B] = [to * Math.exp(p1), to * Math.exp(q1)];
  let G = (to - 0.2126 * R - 0.0722 * B) / 0.7152;
  if (hair) {
    // Most of the way to the colour hair of that kind is in the look, unless it's some other colour altogether: pink hair stays pink.
    const [L, a, b1] = toLab(Math.max(R, 0), Math.max(G, 0), Math.max(B, 0));
    let [a1, b2] = HAIR[hair].map((f) => f(clamp(L, 0, 100)));
    // (Ginger's redder than that, and honey blonde with the sun on it more golden. Those stay as rich as they were: only dull hair's brought up to it.)
    const [R0, B0] = [to * Math.exp(p), to * Math.exp(q)];
    const [, a0, b0] = toLab(R0, Math.max(0, (to - 0.2126 * R0 - 0.0722 * B0) / 0.7152), B0);
    if (hair === "golden") [a1, b2] = [a1 + 0.85 * Math.max(0, a0 - a1), b2 + 0.75 * Math.max(0, b0 - b2)];
    // (Where black hair's light, that's a glint, or the wall showing through it.)
    const k = (hair === "golden" ? 0.88 : 0.7 - 0.6 * ease(18, 45, L)) * (1 - ease(20, 42, Math.hypot(a - a1, b1 - b2))) * (1 - ease(9, 16, -b0) * (1 - blueLit)); // (nor is a dark blue lens pushed up into it brown)
    [R, G, B] = fromLab(L, a + (a1 - a) * k, b1 + (b2 - b1) * k);
  }
  // Too bright for a screen, or too colourful: it loses colour, not its light.
  const most = Math.max(R, G, B);
  let k = 1;
  if (most > 1) k = Math.min(k, (1 - to) / Math.max(most - to, 1e-5));
  for (const v of [R, G, B]) if (v < 0) k = Math.min(k, to / (to - v));
  if (k < 1) [R, G, B] = [R, G, B].map((v) => to + (v - to) * clamp(k));
  return [R, G, B].map((v) => toSrgb(clamp(v)));
}
const stored1 = (y) => (y <= 0.0031308 ? y * 12.92 : 1.055 * y ** (1 / 2.4) - 0.055); // `toSrgb`, going past 1
/** `personColour` as a table, for one photo's people. */
export const personTable = (rich, hair, deep, blueLit) => tableOf((r, g, b) => personColour(r, g, b, rich, hair, deep, blueLit));
