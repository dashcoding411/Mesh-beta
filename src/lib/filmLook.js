// The Rolls look: a flash photo from a film point-and-shoot. Clean and crisp,
// with no grain: people lit from the camera, everything behind them falling
// away, rich dark shadows, creamy highlights, warm skin.
//
// It's a darkroom, not a cut-out: nothing traces a person, so there are no
// edges to give it away, and it's plain arithmetic, with no model and nothing
// sent anywhere. In order:
// - meter: a slight correction for coloured light, and exposure;
// - ease the finest texture (phones sharpen every pore), a little more on
//   skin, where straight-on light hides texture;
// - colour (`filmTable`), the same for the whole photo: a film tone curve,
//   mid-tones down and highlights rolled off to cream; walls and wood deeper;
//   greens darker and toward olive; skies pale and a little cyan; pinks and
//   reds warmer; skin richer, each person's own colour and shading kept;
// - light (`lightMap`): a big soft pool where the skin tones are, falling off
//   around them the way a flash does. It adds the same amount of light
//   everywhere, so it fills the shadows of a face and hardly touches the side
//   that's already lit. Skies don't fall off: a flash never reached them;
// - the soft shine a flash leaves on a forehead, nose and cheekbone, and a
//   faint warm glow round anything really bright.
// Worked out on small copies of the photo where the result is smooth anyway,
// so a full-size photo takes about a second. Only arrays in and out: the
// canvas side is in `digicam.js`.

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const step = (x, a, b) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toSrgb = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
// How near a hue (degrees) is to `centre`: 1 there, falling away smoothly.
const near = (h, centre, width) => { const d = (((h - centre + 540) % 360) - 180) / width; return Math.exp(-d * d); };

// A smooth curve through points that never dips (monotone cubic,
// Fritsch-Carlson), like dragging points on a photo editor's tone curve.
function monotoneCurve(points) {
  const n = points.length;
  const xs = points.map((pt) => pt[0]);
  const ys = points.map((pt) => pt[1]);
  const d = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  const m = [d[0]];
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  m.push(d[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const k = a * a + b * b;
    if (k > 9) { const t = 3 / Math.sqrt(k); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (x) => {
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

// Colour is worked out in Oklab, where equal steps look equal: lightness, how
// colourful, and hue.
function toOklab(r, g, b) {
  const R = toLinear(r);
  const G = toLinear(g);
  const B = toLinear(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function toLinearRgb(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ];
}
const hueOf = (a, b) => ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;

// Tuned against the look people asked for: mid-tones pulled down, highlights
// held, black almost black.
const TONE = monotoneCurve([[0, 0.008], [0.15, 0.104], [0.3, 0.248], [0.45, 0.4], [0.6, 0.572], [0.72, 0.728], [0.84, 0.872], [0.93, 0.95], [1, 0.99]]);

/** How like skin a colour is, 0 to 1: any skin, from its hue, or skin under pink or blue light. */
export function skinLike(r, g, b) {
  const [L, A, B] = toOklab(r, g, b);
  const C = Math.hypot(A, B);
  const h = hueOf(A, B);
  const colourful = step(C, 0.03, 0.06) * (1 - step(C, 0.14, 0.185));
  return Math.max(near(h, 42, 15) * step(L, 0.16, 0.32), 0.7 * near(h, 345, 26) * step(L, 0.42, 0.6)) * colourful;
}

/** The look's colour, on one colour (0 to 1 each). */
export function filmColour(r, g, b) {
  const [L, A, B] = toOklab(r, g, b);
  const C = Math.hypot(A, B);
  const h = hueOf(A, B);
  const real = step(C, 0.01, 0.05); // greys have no hue to speak of
  const T = TONE(clamp01(L));
  const mid = 4 * T * (1 - T);
  const muted = 1 - step(C, 0.13, 0.19); // skin, wood, walls: not a red jumper
  const light = step(L, 0.45, 0.72);
  const skin = near(h, 42, 18) * real * muted;
  const wood = near(h, 80, 15) * real * muted;
  const sky = near(h, 250, 38) * step(C, 0.03, 0.075) * light;
  const blue = near(h, 262, 34) * real * (1 - light);
  const green = near(h, 130, 28) * real;
  const leaf = near(h, 142, 26) * real; // yellow-greens are already there
  const yellow = near(h, 100, 16) * real;
  const red = near(h, 28, 22) * real * (1 - muted);
  const pink = near(h, 340, 34) * real;

  const l = T + (skin + 0.55 * pink * muted) * 0.075 * mid * (1 - 0.85 * step(T, 0.56, 0.8)) - wood * 0.045 * mid + sky * 0.085 - green * 0.08 * mid;
  // Film gives skin colour, pale skin most, but not where light already hits it:
  // there it goes to cream, not orange.
  const rich = (0.15 + 0.33 * (1 - step(C, 0.045, 0.1)) * step(L, 0.42, 0.62)) * (1 - step(L, 0.62, 0.86));
  const c = C * (1 + rich * skin + 0.12 * wood - 0.33 * sky - 0.12 * blue - 0.02 * green + 0.08 * yellow + 0.14 * red + 0.05 * pink);
  const t = ((h - 5 * skin - 6 * wood - 17 * sky - 16 * leaf - 7 * yellow + 22 * pink) * Math.PI) / 180;

  // Creamy highlights, warm mid-tones and shadows; black and pure white stay clean.
  const high = step(l, 0.62, 0.95) * (1 - 0.45 * step(l, 0.95, 1));
  const low = 1 - step(l, 0.12, 0.45);
  const rest = clamp01(1 - high - low);
  const tint = 1 - 0.58 * sky;
  const floor = step(l, 0, 0.06);
  const a = (c * Math.cos(t) + tint * (0.002 * high + 0.004 * low + 0.006 * rest)) * floor;
  const d = (c * Math.sin(t) + tint * (0.023 * high + 0.01 * low + 0.016 * rest)) * floor;

  // A colour a screen can't show loses colour, not its hue or brightness.
  const fits = (rgb) => Math.min(...rgb) >= -1e-4 && Math.max(...rgb) <= 1.0001;
  let out = toLinearRgb(l, a, d);
  if (!fits(out)) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 12; i++) {
      const k = (lo + hi) / 2;
      if (fits(toLinearRgb(l, a * k, d * k))) lo = k; else hi = k;
    }
    out = toLinearRgb(l, a * lo * 0.96, d * lo * 0.96);
  }
  return out.map(toSrgb);
}

const N = 33;
let table = null;
/** The colour for every pixel, looked up: a 33-step cube of red, green, blue and how like skin it ends up. Made once. */
export function filmTable() {
  if (table) return table;
  const t = new Float32Array(N * N * N * 4);
  let i = 0;
  for (let r = 0; r < N; r++) for (let g = 0; g < N; g++) for (let b = 0; b < N; b++) {
    const [x, y, z] = filmColour(r / (N - 1), g / (N - 1), b / (N - 1));
    t[i++] = x; t[i++] = y; t[i++] = z; t[i++] = skinLike(x, y, z);
  }
  table = t;
  return t;
}

// Reads the table between its steps (tetrahedral) into `out`: r, g, b, skin.
function look(t, r, g, b, out) {
  const fr = clamp01(r) * (N - 1);
  const fg = clamp01(g) * (N - 1);
  const fb = clamp01(b) * (N - 1);
  const ir = Math.min(N - 2, fr | 0);
  const ig = Math.min(N - 2, fg | 0);
  const ib = Math.min(N - 2, fb | 0);
  const x = fr - ir;
  const y = fg - ig;
  const z = fb - ib;
  const at = ((ir * N + ig) * N + ib) * 4;
  const R = N * N * 4;
  const G = N * 4;
  const far = at + R + G + 4;
  let p; let q; let w0; let w1; let w2; let w3;
  if (x >= y) {
    if (y >= z) { p = at + R; q = p + G; w0 = 1 - x; w1 = x - y; w2 = y - z; w3 = z; }
    else if (x >= z) { p = at + R; q = p + 4; w0 = 1 - x; w1 = x - z; w2 = z - y; w3 = y; }
    else { p = at + 4; q = p + R; w0 = 1 - z; w1 = z - x; w2 = x - y; w3 = y; }
  } else if (z >= y) { p = at + 4; q = p + G; w0 = 1 - z; w1 = z - y; w2 = y - x; w3 = x; }
  else if (z >= x) { p = at + G; q = p + 4; w0 = 1 - y; w1 = y - z; w2 = z - x; w3 = x; }
  else { p = at + G; q = p + R; w0 = 1 - y; w1 = y - x; w2 = x - z; w3 = z; }
  out[0] = w0 * t[at] + w1 * t[p] + w2 * t[q] + w3 * t[far];
  out[1] = w0 * t[at + 1] + w1 * t[p + 1] + w2 * t[q + 1] + w3 * t[far + 1];
  out[2] = w0 * t[at + 2] + w1 * t[p + 2] + w2 * t[q + 2] + w3 * t[far + 2];
  out[3] = w0 * t[at + 3] + w1 * t[p + 3] + w2 * t[q + 3] + w3 * t[far + 3];
}

// One box blur of any width (`r` whole pixels each side plus a fraction `f` of the next), edges held.
function box(src, w, h, r, f) {
  const k = 1 / (2 * r + 1 + 2 * f);
  const mid = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const last = row + w - 1;
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += src[i < 0 ? row : Math.min(last, row + i)];
    for (let x = 0; x < w; x++) {
      const a = x - r - 1 < 0 ? row : row + x - r - 1;
      const b = x + r + 1 >= w ? last : row + x + r + 1;
      mid[row + x] = (sum + f * (src[a] + src[b])) * k;
      sum += src[b] - src[x - r < 0 ? row : row + x - r];
    }
  }
  // Down the columns a row at a time, which is much quicker on memory.
  const sum = new Float64Array(w);
  for (let i = -r; i <= r; i++) { const row = Math.max(0, Math.min(h - 1, i)) * w; for (let x = 0; x < w; x++) sum[x] += mid[row + x]; }
  for (let y = 0; y < h; y++) {
    const a = Math.max(0, y - r - 1) * w;
    const b = Math.min(h - 1, y + r + 1) * w;
    const c = Math.max(0, y - r) * w;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      out[row + x] = (sum[x] + f * (mid[a + x] + mid[b + x])) * k;
      sum[x] += mid[b + x] - mid[c + x];
    }
  }
  return out;
}

/** A blur close to a Gaussian of `sigma` pixels, any size at the same cost. */
export function blur(src, w, h, sigma) {
  if (!(sigma > 0.05)) return Float32Array.from(src);
  const v = (sigma * sigma) / 3; // three boxes
  const r = Math.floor((Math.sqrt(12 * v + 1) - 1) / 2);
  const f = ((2 * r + 1) * (3 * v - r * (r + 1))) / (6 * ((r + 1) * (r + 1) - v));
  return box(box(box(src, w, h, r, f), w, h, r, f), w, h, r, f);
}

// A copy at half the size, each pixel the average of the four it covers.
function halve(src, w, h) {
  const w2 = (w + 1) >> 1;
  const h2 = (h + 1) >> 1;
  const out = new Float32Array(w2 * h2);
  for (let y = 0; y < h2; y++) {
    const a = 2 * y * w;
    const b = Math.min(h - 1, 2 * y + 1) * w;
    for (let x = 0; x < w2; x++) {
      const l = 2 * x;
      const r = Math.min(w - 1, l + 1);
      out[y * w2 + x] = (src[a + l] + src[a + r] + src[b + l] + src[b + r]) / 4;
    }
  }
  return out;
}

// A copy at any smaller size, each pixel the average of what it covers.
function shrink(src, w, h, tw, th) {
  const out = new Float32Array(tw * th);
  const n = new Uint32Array(tw * th);
  for (let y = 0; y < h; y++) {
    const row = Math.min(th - 1, ((y * th) / h) | 0) * tw;
    for (let x = 0; x < w; x++) { const i = row + Math.min(tw - 1, ((x * tw) / w) | 0); out[i] += src[y * w + x]; n[i]++; }
  }
  for (let i = 0; i < out.length; i++) out[i] /= n[i] || 1;
  return out;
}

// Back up from a small copy, smoothly.
function enlarge(src, w, h, tw, th) {
  const out = new Float32Array(tw * th);
  for (let y = 0; y < th; y++) {
    const v = Math.max(0, Math.min(h - 1, ((y + 0.5) * h) / th - 0.5));
    const y0 = Math.min(h - 1, v | 0);
    const y1 = Math.min(h - 1, y0 + 1);
    const ty = v - y0;
    for (let x = 0; x < tw; x++) {
      const u = Math.max(0, Math.min(w - 1, ((x + 0.5) * w) / tw - 0.5));
      const x0 = u | 0;
      const x1 = Math.min(w - 1, x0 + 1);
      const tx = u - x0;
      out[y * tw + x] = (src[y0 * w + x0] * (1 - tx) + src[y0 * w + x1] * tx) * (1 - ty) + (src[y1 * w + x0] * (1 - tx) + src[y1 * w + x1] * tx) * ty;
    }
  }
  return blur(out, tw, th, tw / w / 2);
}

// Smooths texture finer than `r` pixels but leaves edges alone (a guided
// filter): the result is `a` times the pixel plus `b`.
function easing(mean, square, w, h, r, softness) {
  const m = box(mean, w, h, r, 0);
  const s = box(square, w, h, r, 0);
  const a = new Float32Array(m.length);
  const b = new Float32Array(m.length);
  for (let i = 0; i < m.length; i++) {
    const v = Math.max(0, s[i] - m[i] * m[i]);
    a[i] = v / (v + softness);
    b[i] = m[i] * (1 - a[i]);
  }
  return { a: box(a, w, h, r, 0), b: box(b, w, h, r, 0) };
}

/**
 * What the light in a photo is doing, from a small copy (linear r, g, b): how
 * much to correct each channel, exposure included, and how bright it is overall.
 */
export function meter(r, g, b) {
  let er = 0;
  let eg = 0;
  let eb = 0;
  const ys = new Float32Array(r.length);
  for (let i = 0; i < r.length; i++) {
    const y = luma(r[i], g[i], b[i]);
    ys[i] = toSrgb(y);
    // The brighter colours say what colour the light is, except blown-out ones.
    if (Math.max(r[i], g[i], b[i]) < 0.96 && y > 0.004) { er += r[i] ** 5; eg += g[i] ** 5; eb += b[i] ** 5; }
  }
  ys.sort();
  const median = ys[ys.length >> 1];
  const bright = ys[Math.floor(ys.length * 0.95)];
  let wb = [er, eg, eb].map((e) => Math.max(1e-6, e) ** 0.2);
  const level = luma(...wb);
  // Only part of the way: a warm bar should still look warm.
  wb = wb.map((e) => Math.min(1.16, Math.max(0.86, (e / level) ** -0.3)));
  const y = luma(...wb);
  const off = Math.log2(0.44 / Math.max(median, 0.05));
  let stops = off < 0 ? Math.max(-0.3, off * 0.32) : Math.min(0.22, off * 0.22);
  if (stops > 0) stops = Math.min(stops, Math.max(0, 2.2 * Math.log2(0.86 / Math.max(bright, 0.05)))); // nothing already bright gets brighter
  const gain = 2 ** stops;
  return { gains: wb.map((v) => (v / y) * gain), median };
}

/**
 * Where the light goes, from a small copy of the graded photo: `pool`, 1 where
 * the people are and falling away around them (the middle, when nobody's
 * there); `fall`, how many stops the rest goes down; and `lift`, how many
 * stops the people come up.
 */
export function lightMap(r, g, b, skin, w, h, median, { flash = true, fired = false } = {}) {
  const n = w * h;
  const long = Math.max(w, h);
  const s = blur(skin, w, h, long * 0.0125);
  const mid = new Float32Array(n);
  const people = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    mid[i] = Math.exp(-((((x + 0.5) / w - 0.5) / 0.42) ** 2 + (((y + 0.5) / h - 0.52) / 0.46) ** 2));
    people[i] = s[i] * (0.35 + 0.65 * mid[i]);
  }
  const close = blur(people, w, h, long * 0.085);
  const wide = blur(people, w, h, long * 0.17);
  let topClose = 0;
  let topWide = 0;
  for (let i = 0; i < n; i++) { topClose = Math.max(topClose, close[i]); topWide = Math.max(topWide, wide[i]); }
  const found = step(topClose, 0.03, 0.11);

  const pool = new Float32Array(n);
  const sky = new Float32Array(n);
  const seen = [];
  let weight = 0;
  for (let i = 0; i < n; i++) {
    const q = (0.55 * close[i]) / Math.max(topClose, 1e-6) + (0.45 * wide[i]) / Math.max(topWide, 1e-6);
    pool[i] = found * q + (1 - found) * mid[i];
    const k = people[i] * q;
    if (k > 0.001) { seen.push([luma(toLinear(clamp01(r[i])), toLinear(clamp01(g[i])), toLinear(clamp01(b[i]))), k]); weight += k; }
    const [L, A, B] = toOklab(clamp01(r[i]), clamp01(g[i]), clamp01(b[i]));
    sky[i] = Math.max(near(hueOf(A, B), 235, 50) * step(Math.hypot(A, B), 0.015, 0.04) * step(L, 0.55, 0.75), step(L, 0.9, 0.97));
  }
  // Metered on the shaded side of the skin, not on a bright hand or a pale wall.
  seen.sort((x, y) => x[0] - y[0]);
  let face = 0.36;
  for (let i = 0, sum = 0; i < seen.length; i++) { sum += seen[i][1]; if (sum >= weight * 0.42) { face = seen[i][0]; break; } }
  const lift = found * Math.min(1, Math.max(0.06, 0.8 * Math.log2(0.36 / Math.max(face, 0.02)))) * (!flash ? 0.35 : fired ? 0.45 : 1);
  const clear = blur(sky, w, h, 2);
  // A dark room falls away more than a bright day.
  const depth = (0.62 + 0.42 * (1 - step(median, 0.3, 0.58))) * (flash ? 1 : 0.6);
  const fall = new Float32Array(n);
  for (let i = 0; i < n; i++) fall[i] = depth * Math.max(0, 1 - pool[i]) ** 1.5 * (1 - 0.5 * mid[i]) * (1 - 0.75 * clear[i]);
  return { pool, fall, lift, face, found };
}

const STEPS = 8191;
let tables = null;
const curves = () => {
  if (!tables) {
    tables = { linear: new Float32Array(STEPS + 1), srgb: new Float32Array(STEPS + 1) };
    for (let i = 0; i <= STEPS; i++) { tables.linear[i] = toLinear(i / STEPS); tables.srgb[i] = toSrgb(i / STEPS) * 255; }
  }
  return tables;
};

/**
 * Develops RGBA pixels in place. `flash` off keeps the film colour but lights
 * people much less and lets the rest fall away less. `fired` is for a photo a
 * real flash lit, which needs little light adding.
 */
export function developPixels(px, width, height, { flash = true, fired = false } = {}) {
  const T = filmTable();
  const { linear, srgb } = curves();
  const long = Math.max(width, height);
  const c4 = new Float32Array(4);

  // Three small copies: a half, a quarter and one 96 pixels long.
  const w2 = (width + 1) >> 1;
  const h2 = (height + 1) >> 1;
  const w4 = (w2 + 1) >> 1;
  const h4 = (h2 + 1) >> 1;
  const tiny = Math.min(96, w4 > h4 ? w4 : h4) / long;
  const tw = Math.max(1, Math.round(width * tiny));
  const th = Math.max(1, Math.round(height * tiny));
  const n2 = w2 * h2;
  const n4 = w4 * h4;

  // Meter, then exposure and light colour as one curve per channel, easing
  // into white instead of clipping.
  const planes = [new Float32Array(n2), new Float32Array(n2), new Float32Array(n2)];
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
    const a = (2 * y * width + 2 * x) * 4;
    const r = 2 * x + 1 < width ? 4 : 0;
    const d = 2 * y + 1 < height ? width * 4 : 0;
    for (let k = 0; k < 3; k++) planes[k][y * w2 + x] = (px[a + k] + px[a + r + k] + px[a + d + k] + px[a + r + d + k]) / 1020;
  }
  const small = planes.map((p) => shrink(p, w2, h2, tw, th).map(toLinear));
  const { gains, median } = meter(...small);
  const [R, G, B] = gains.map((gain) => Float32Array.from({ length: 256 }, (_, i) => {
    const v = toLinear(i / 255) * gain;
    return toSrgb(v > 0.8 ? 0.8 + 0.2 * (1 - Math.exp(-(v - 0.8) / 0.2)) : v);
  }));

  // The half copy: brightness (and its square, for how rough it is) and colour.
  const Y = new Float32Array(n2);
  const YY = new Float32Array(n2);
  let U = new Float32Array(n2);
  let V = new Float32Array(n2);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
    const a = (2 * y * width + 2 * x) * 4;
    const right = 2 * x + 1 < width ? 4 : 0;
    const down = 2 * y + 1 < height ? width * 4 : 0;
    const i = y * w2 + x;
    for (const j of [a, a + right, a + down, a + right + down]) {
      const r = R[px[j]];
      const b = B[px[j + 2]];
      const v = luma(r, G[px[j + 1]], b);
      Y[i] += v / 4; YY[i] += (v * v) / 4; U[i] += (r - v) / 4; V[i] += (b - v) / 4;
    }
  }
  // Colour is smoother than light in an old camera: no speckle in the shadows.
  const speck = Math.max(1, Math.round(long * 0.0008));
  U = box(box(U, w2, h2, speck, 0), w2, h2, speck, 0);
  V = box(box(V, w2, h2, speck, 0), w2, h2, speck, 0);
  const fine = easing(Y, YY, w2, h2, Math.max(1, Math.round(long * 0.0007)), 0.0012);
  const eased = new Float32Array(n2);
  const easedSq = new Float32Array(n2);
  for (let i = 0; i < n2; i++) { eased[i] = fine.a[i] * Y[i] + fine.b[i]; easedSq[i] = eased[i] * eased[i]; }
  const form = easing(eased, easedSq, w2, h2, Math.max(1, Math.round(long * 0.0021)), 0.001);

  // The quarter copy, developed ahead of the photo to see where everything ends up.
  const y4 = halve(eased, w2, h2);
  const u4 = halve(U, w2, h2);
  const v4 = halve(V, w2, h2);
  const r4 = new Float32Array(n4);
  const g4 = new Float32Array(n4);
  const b4 = new Float32Array(n4);
  let skin = new Float32Array(n4);
  const Y4 = new Float32Array(n4);
  for (let i = 0; i < n4; i++) {
    look(T, y4[i] + u4[i], y4[i] - (0.2126 * u4[i] + 0.0722 * v4[i]) / 0.7152, y4[i] + v4[i], c4);
    r4[i] = c4[0]; g4[i] = c4[1]; b4[i] = c4[2]; skin[i] = c4[3];
    Y4[i] = luma(c4[0], c4[1], c4[2]);
  }
  const sigma = (share) => (long * share) / 4;
  skin = blur(skin, w4, h4, sigma(0.0022));
  const base = blur(Y4, w4, h4, sigma(0.02));
  const punch = (y, around, s) => Math.max(-0.2, Math.min(0.2, y - around)) * 0.56 * y * (1 - y) * (1 - 0.6 * s);
  for (let i = 0; i < n4; i++) { const p = punch(Y4[i], base[i], skin[i]); r4[i] = clamp01(r4[i] + p); g4[i] = clamp01(g4[i] + p); b4[i] = clamp01(b4[i] + p); }

  const map = lightMap(...[r4, g4, b4, skin].map((p) => shrink(p, w4, h4, tw, th)), tw, th, median, { flash, fired });
  const pool = enlarge(map.pool, tw, th, w4, h4);
  const fall = enlarge(map.fall, tw, th, w4, h4);
  const lit = new Float32Array(n4); // brightness of the skin about here
  const about = new Float32Array(n4);
  const Yl = new Float32Array(n4);
  for (let i = 0; i < n4; i++) {
    r4[i] = toLinear(r4[i]); g4[i] = toLinear(g4[i]); b4[i] = toLinear(b4[i]);
    Yl[i] = luma(r4[i], g4[i], b4[i]);
    lit[i] = Yl[i] * skin[i];
  }
  const litNear = blur(lit, w4, h4, sigma(0.014));
  const skinNear = blur(skin, w4, h4, sigma(0.014));
  const gain = new Float32Array(n4);
  // With a flash a camera lets in less of the room's light, so what the room
  // lit comes down a little as the flash fills in the rest.
  const room = 1 - 0.3 * Math.min(1, map.lift / 0.6);
  const added = 2 ** map.lift - room;
  const lightUp = (v, g) => (g > 1 ? (v * g) / (1 + v * (g - 1)) : v * g); // eases into white
  for (let i = 0; i < n4; i++) {
    const here = (litNear[i] + 0.02 * Yl[i]) / (skinNear[i] + 0.02);
    const fill = room + added * Math.min(2.4, (map.face + 0.04) / (here + 0.04));
    gain[i] = 2 ** (Math.log2(fill) * pool[i] * (0.3 + 0.7 * skin[i]) - fall[i]);
    r4[i] = lightUp(r4[i], gain[i]); g4[i] = lightUp(g4[i], gain[i]); b4[i] = lightUp(b4[i], gain[i]);
    about[i] = toSrgb(luma(r4[i], g4[i], b4[i]));
  }
  // The shine: broad, never pore by pore.
  const sharp = blur(about, w4, h4, sigma(0.0032));
  const soft = blur(about, w4, h4, sigma(0.017));
  const shine = new Float32Array(n4);
  const shiny = flash ? 2.4 * Math.min(1, map.lift / 0.6) : 0;
  let glowing = 0;
  for (let i = 0; i < n4; i++) {
    const s = Math.min(0.5, shiny * Math.max(0, Math.min(0.12, sharp[i] - soft[i])) * skin[i] * pool[i] * step(about[i], 0.4, 0.64) * (1 - 0.8 * step(about[i], 0.66, 0.86)));
    shine[i] = s;
    r4[i] += (1 - r4[i]) * s; g4[i] += (0.96 - g4[i]) * s; b4[i] += (0.9 - b4[i]) * s;
    const k = step(luma(r4[i], g4[i], b4[i]), 0.62, 1);
    r4[i] *= k; g4[i] *= k; b4[i] *= k;
    glowing += (r4[i] + g4[i] + b4[i]) / 3;
  }
  // The glow: less of it the more of the photo is bright.
  const strength = 0.17 / (1 + (9 * glowing) / n4);
  const glow = [[r4, 1.35], [g4, 0.92], [b4, 0.6]].map(([p, tint]) => {
    const tight = blur(p, w4, h4, sigma(0.0045));
    const loose = blur(p, w4, h4, sigma(0.024));
    return tight.map((v, i) => (0.65 * v + 0.35 * loose[i]) * strength * tint);
  });

  // The photo itself, a row at a time, reading the small copies between their pixels.
  const halves = [fine.a, fine.b, form.a, form.b, U, V];
  const quarters = [skin, base, gain, shine, ...glow];
  const row2 = halves.map(() => new Float32Array(w2 + 1));
  const row4 = quarters.map(() => new Float32Array(w4 + 1));
  const place = (size, small_, by) => {
    const at = new Int32Array(size);
    const t = new Float32Array(size);
    for (let i = 0; i < size; i++) {
      const v = Math.max(0, Math.min(small_ - 1, (i + 0.5) / by - 0.5));
      at[i] = v | 0;
      t[i] = v - at[i];
    }
    return { at, t };
  };
  const x2 = place(width, w2, 2);
  const x4 = place(width, w4, 4);
  const y2 = place(height, h2, 2);
  const y4p = place(height, h4, 4);
  const fillRows = (rows, maps, w, h, { at, t }, y) => {
    const a = at[y] * w;
    const b = Math.min(h - 1, at[y] + 1) * w;
    const f = t[y];
    for (let m = 0; m < maps.length; m++) {
      const src = maps[m];
      const out = rows[m];
      for (let x = 0; x < w; x++) out[x] = src[a + x] + (src[b + x] - src[a + x]) * f;
      out[w] = out[w - 1];
    }
  };
  const [fa, fb, ma, mb, ru, rv] = row2;
  const [rs, rb, rg, rh, g0, g1, g2] = row4;
  let seed = 1;
  for (let y = 0; y < height; y++) {
    fillRows(row2, halves, w2, h2, y2, y);
    fillRows(row4, quarters, w4, h4, y4p, y);
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const h = x2.at[x];
      const th2 = x2.t[x];
      const q = x4.at[x];
      const tq = x4.t[x];
      const v0 = luma(R[px[i]], G[px[i + 1]], B[px[i + 2]]);
      const v1 = (fa[h] + (fa[h + 1] - fa[h]) * th2) * v0 + fb[h] + (fb[h + 1] - fb[h]) * th2;
      const v2 = (ma[h] + (ma[h + 1] - ma[h]) * th2) * v1 + mb[h] + (mb[h + 1] - mb[h]) * th2;
      const s = rs[q] + (rs[q + 1] - rs[q]) * tq;
      const v = v2 + (v1 - v2) * (1 - 0.38 * s) + (v0 - v1) * (0.55 - 0.17 * s);
      const u = ru[h] + (ru[h + 1] - ru[h]) * th2;
      const w = rv[h] + (rv[h + 1] - rv[h]) * th2;
      look(T, v + u, v - (0.2126 * u + 0.0722 * w) / 0.7152, v + w, c4);
      const p = punch(luma(c4[0], c4[1], c4[2]), rb[q] + (rb[q + 1] - rb[q]) * tq, s);
      const g = rg[q] + (rg[q + 1] - rg[q]) * tq;
      const sh = rh[q] + (rh[q + 1] - rh[q]) * tq;
      // Under half a level of noise, so a smooth sky doesn't band. Not grain: nobody can see it.
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      const dither = (seed >>> 8) / 16777216 - 0.5;
      for (let k = 0; k < 3; k++) {
        let l = lightUp(linear[(clamp01(c4[k] + p) * STEPS + 0.5) | 0], g);
        l += ((k === 0 ? 1 : k === 1 ? 0.96 : 0.9) - l) * sh;
        const gl = k === 0 ? g0 : k === 1 ? g1 : g2;
        l = 1 - (1 - clamp01(l)) * (1 - (gl[q] + (gl[q + 1] - gl[q]) * tq));
        px[i + k] = srgb[(clamp01(l) * STEPS + 0.5) | 0] + dither;
      }
      px[i + 3] = 255;
    }
  }
  return { lift: map.lift, face: map.face, found: map.found, median };
}
