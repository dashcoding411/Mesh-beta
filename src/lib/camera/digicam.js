// The Rolls look: a nostalgic camera, not a modern phone, and which one
// depends on the light. With the flash on it's an early-2000s compact with
// a xenon pop-up flash: more contrast, a lower black floor, punchy primaries
// and little warming. With it off it's warm 35mm film: a lifted black floor,
// soft highlight roll-off and gentle amber. Both undo what a phone's
// processing adds, and stay restrained so the photo survives. First, so the
// look lands the same whatever the light:
// - the frame is evened out (evenOut): its darkest and brightest parts set
//   near black and white within limits, a dim photo's middle lifted (not
//   with the flash, whose dark backgrounds are the point), and most of a
//   colour cast taken out (lamp orange, party-light purple);
// - the phone's coloured speckle in a dim photo is cleaned off (quietColour);
// - and it's always developed at full size: a smaller frame (zoomed in, or a
//   camera that sends less) is enlarged smoothly and sharpened back, so the
//   grain sits on a clean, full-size picture rather than a small, soft one.
// Then the look:
// - a tiny blur (about 0.7 px) takes off the phone's edge sharpening, on
//   frames that weren't enlarged;
// - a tone curve lifts the black floor while keeping deep shadows dense, adds
//   a little punch in the upper mid-tones, and rolls the top off to a soft
//   white instead of clipping;
// - split toning: gold highlights; shadows slightly magenta with the flash,
//   cool teal without, the way scanned film's murky shadows go;
// - colour like film and early CCDs: reds and oranges warmer (skin a little
//   brighter), yellows toward orange, greens toward olive and quieter, blues
//   toward cyan and quieter, muted colours lifted and loud ones calmed;
// - grain you can see, like a scanned roll: soft clumps of mixed sizes like
//   real crystals, mostly brightness with a faint colour speckle, strongest
//   in the mid-tones but running through shadows and sky too, heavier
//   without the flash;
// - the lens: a cheap lens's softness toward the edges and corners, so the
//   middle stands out, a flash's fall-off (or a gentle vignette), a faint
//   red-cyan fringe toward the corners, and a faint warm halation round
//   bright spots;
// - and the date stamp.
// Baked into the JPEG at capture, so it looks the same wherever it's shared.

import { stampLayout, stampText } from "./stamp";
import { backgroundTurn } from "./flashSync";

export const OUTPUT_LONG_SIDE = 2048;
export const JPEG_QUALITY = 0.92;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Somewhere to draw: a canvas, or in a worker (which has no page) an off-screen one. */
function makeCanvas(width, height) {
  if (typeof document === "undefined") return new OffscreenCanvas(width, height);
  return Object.assign(document.createElement("canvas"), { width, height });
}

/** A canvas as a JPEG Blob. */
function toJpeg(canvas, quality) {
  if (canvas.convertToBlob) return canvas.convertToBlob({ type: "image/jpeg", quality });
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't develop the photo"))), "image/jpeg", quality);
  });
}

/** Small, fast, seedable random numbers, so a photo's grain is repeatable in tests. */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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

// The two looks. Curves are (in, out) from 0 to 1.
const LOOKS = {
  // Flash: an early-2000s compact. Black at about 8, white at about 242.
  flash: {
    curve: monotoneCurve([[0, 0.03], [0.1, 0.075], [0.25, 0.22], [0.5, 0.5], [0.75, 0.795], [0.9, 0.905], [1, 0.95]]),
    warm: 0.01, sat: 1, vibrance: 0.18, greens: 0.88, blues: 0.88, falloff: [0.82, 0.2], grain: 1.3,
    shade: [0.012, -0.004, 0.02], tint: -0.006,
  },
  // No flash: warm 35mm film. Black lifted to a murky 19 or so, white at
  // about 240.
  ambient: {
    curve: monotoneCurve([[0, 0.075], [0.1, 0.12], [0.25, 0.25], [0.5, 0.5], [0.75, 0.772], [0.9, 0.885], [1, 0.94]]),
    warm: 0.03, sat: 0.93, vibrance: 0.22, greens: 0.8, blues: 0.88, falloff: null, grain: 1.75,
    shade: [-0.006, 0.006, 0.02], tint: 0,
  },
};
const lookFor = (flash) => (flash ? LOOKS.flash : LOOKS.ambient);

/**
 * Per-channel tone curves (0 to 255 in, 0 to 255 out): the look's curve
 * with gold highlights (less under flash) and tinted shadows: slightly
 * magenta with a touch of magenta overall under flash, cool teal without.
 */
export function digicamCurves({ flash = true } = {}) {
  const { curve, warm, shade, tint } = lookFor(flash);
  const r = new Uint8ClampedArray(256);
  const g = new Uint8ClampedArray(256);
  const b = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) {
    const y = curve(i / 255);
    const shadow = Math.max(0, 1 - y * 2.2);
    const high = Math.max(0, y * 1.8 - 0.8);
    r[i] = Math.round(255 * clamp01(y + warm * high + shade[0] * shadow));
    g[i] = Math.round(255 * clamp01(y + tint + shade[1] * shadow));
    b[i] = Math.round(255 * clamp01(y - warm * 1.3 * high + shade[2] * shadow));
  }
  return { r, g, b };
}

// How near a hue (degrees) is to `centre`: 1 there, easing to 0 at `width` away.
const near = (h, centre, width) => {
  const x = Math.abs(((h - centre + 540) % 360) - 180) / width;
  return x >= 1 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * x);
};

// The look's colour, on one pixel (0 to 255 in `c`, changed in place), in
// hue, saturation and lightness.
function filmColour(c, look) {
  const r = c[0] / 255;
  const g = c[1] / 255;
  const b = c[2] / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let l = (max + min) / 2;
  const d = max - min;
  if (d < 0.004) return;
  let s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  if (h < 0) h += 360;
  const red = near(h, 0, 30);
  const orange = near(h, 30, 25);
  const yellow = near(h, 58, 25);
  const green = near(h, 115, 50);
  const blue = near(h, 220, 40);
  h += 5 * red - 10 * yellow - 12 * green - 15 * blue; // reds warmer, yellows toward orange, greens toward olive, blues toward cyan
  s *= look.sat * (1 + look.vibrance * (1 - s)) * (1 - (1 - look.greens) * green) * (1 - (1 - look.blues) * blue);
  if (s > 1) s = 1;
  l += 0.03 * orange * (1 - l); // skin a little brighter
  // Back to RGB.
  const q = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = q * (1 - Math.abs((hp % 2) - 1));
  const m = l - q / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hp < 1) { r1 = q; g1 = x; } else if (hp < 2) { r1 = x; g1 = q; } else if (hp < 3) { g1 = q; b1 = x; } else if (hp < 4) { g1 = x; b1 = q; } else if (hp < 5) { r1 = x; b1 = q; } else { r1 = q; b1 = x; }
  c[0] = (r1 + m) * 255;
  c[1] = (g1 + m) * 255;
  c[2] = (b1 + m) * 255;
}

/**
 * Develops RGBA pixels in place. `soft` is the same image very slightly
 * blurred, to take off the phone's sharpening; `blur`, if given, more so,
 * for the lens going soft toward the edges. `flash` picks the look (and
 * lights the middle with fall-off to the corners). The grain is seeded, so
 * the same photo develops the same way.
 */
export function gradePixels(px, soft, width, height, { flash = true, seed = 1, blur = null, soften = 0.7, edges = 0.85 } = {}) {
  const look = lookFor(flash);
  const { r: R, g: G, b: B } = digicamCurves({ flash });
  const rand = rng(seed);
  const cx = width / 2;
  const cy = height / 2;
  const maxD = Math.hypot(cx, cy);
  const SOFTEN = soften;
  // Grain in soft clumps of two sizes: random fields (near-Gaussian),
  // sampled smoothly, plus a little fine texture on top.
  const clumps = (size) => {
    const w = Math.ceil(width / size) + 2;
    const field = new Float32Array(w * (Math.ceil(height / size) + 2));
    for (let i = 0; i < field.length; i++) field[i] = rand() + rand() + rand() - 1.5;
    // Where each column falls in the field, the same on every row.
    const at = new Int32Array(width);
    const part = new Float64Array(width);
    for (let x = 0; x < width; x++) { const fx = x / size; at[x] = fx | 0; part[x] = fx - at[x]; }
    return { size, w, field, at, part, row: 0, ty: 0 };
  };
  const startRow = (f, y) => {
    const fy = y / f.size;
    const y0 = fy | 0;
    f.row = y0 * f.w;
    f.ty = fy - y0;
  };
  const sample = (f, x) => {
    const { field, w, ty } = f;
    const tx = f.part[x];
    const k = f.row + f.at[x];
    return (field[k] * (1 - tx) + field[k + 1] * tx) * (1 - ty) + (field[k + w] * (1 - tx) + field[k + w + 1] * tx) * ty;
  };
  const fine = clumps(1.6);
  const coarse = clumps(3.4);
  // The colour speckle: two fields, red against green and blue against green.
  const speckA = clumps(2.2);
  const speckB = clumps(2.2);
  const c = new Float32Array(3);
  for (let y = 0; y < height; y++) {
    startRow(fine, y);
    startRow(coarse, y);
    startRow(speckA, y);
    startRow(speckB, y);
    const dy = y - cy;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      let r0 = px[i] + SOFTEN * (soft[i] - px[i]);
      let g0 = px[i + 1] + SOFTEN * (soft[i + 1] - px[i + 1]);
      let b0 = px[i + 2] + SOFTEN * (soft[i + 2] - px[i + 2]);
      const dx = x - cx;
      const d = Math.sqrt(dx * dx + dy * dy) / maxD;

      // The lens: sharp in the middle, going soft toward the edges and most
      // in the corners.
      if (blur && d > 0.4) {
        const e = ((d - 0.4) / 0.6) ** 2 * edges;
        r0 += e * (blur[i] - r0);
        g0 += e * (blur[i + 1] - g0);
        b0 += e * (blur[i + 2] - b0);
      }

      // Flash: a hard pop in the middle falling off to the corners. Without
      // it, a gentle lens vignette.
      const light = look.falloff
        ? look.falloff[0] + look.falloff[1] * Math.exp(-(d * d) / 0.28)
        : 1 - 0.18 * d * d;
      c[0] = r0 * light; c[1] = g0 * light; c[2] = b0 * light;

      filmColour(c, look);
      const r = R[c[0] < 0 ? 0 : c[0] > 255 ? 255 : c[0] | 0];
      const g = G[c[1] < 0 ? 0 : c[1] > 255 ? 255 : c[1] | 0];
      const b = B[c[2] < 0 ? 0 : c[2] > 255 ? 255 : c[2] | 0];

      // Grain: mostly brightness, strongest in the mid-tones, with a faint
      // colour speckle.
      const clump = sample(fine, x) * 0.7 + sample(coarse, x) * 0.5;
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const amount = 10 * look.grain * (0.4 + 2.4 * lum * (1 - lum));
      const n = (clump + (rand() - 0.5) * 0.45) * amount;
      const sa = sample(speckA, x) * amount * 0.3;
      const sb = sample(speckB, x) * amount * 0.3;
      px[i] = r + n + sa;
      px[i + 1] = g + n - (sa + sb) * 0.5;
      px[i + 2] = b + n + sb;
    }
  }
  return px;
}

const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

/**
 * What a frame needs before the look goes on, from a sample of its pixels
 * (every `step`th each way): where its darkest and brightest parts sit (the
 * 0.5% and 99.5% points of brightness), its middle brightness, the average
 * colour of its mid-tones (its colour cast; null if too few), and how noisy
 * it is (an estimate of the noise's spread, from each pixel against its
 * neighbours).
 */
export function frameStats(px, width, height, step = 4) {
  const hist = new Uint32Array(256);
  const diffs = new Uint32Array(256);
  let n = 0;
  let mid = 0;
  let sr = 0;
  let sg = 0;
  let sb = 0;
  const row = width * 4;
  for (let y = 1; y < height - 1; y += step) {
    for (let x = 1; x < width - 1; x += step) {
      const i = (y * width + x) * 4;
      const r = px[i];
      const g = px[i + 1];
      const b = px[i + 2];
      const l = luma(r, g, b);
      hist[l | 0]++;
      n++;
      // The cast comes from mid-tones that aren't strongly coloured.
      if (l >= 30 && l <= 225 && Math.max(r, g, b) - Math.min(r, g, b) < 100) { sr += r; sg += g; sb += b; mid++; }
      const around = (luma(px[i - 4], px[i - 3], px[i - 2]) + luma(px[i + 4], px[i + 5], px[i + 6])
        + luma(px[i - row], px[i - row + 1], px[i - row + 2]) + luma(px[i + row], px[i + row + 1], px[i + row + 2])) / 4;
      diffs[Math.min(255, Math.round(Math.abs(l - around)))]++;
    }
  }
  const point = (counts, total, p) => {
    let seen = 0;
    for (let v = 0; v < 256; v++) { seen += counts[v]; if (seen >= total * p) return v; }
    return 255;
  };
  return {
    black: point(hist, n, 0.005),
    white: point(hist, n, 0.995),
    median: point(hist, n, 0.5),
    cast: mid >= Math.max(20, n * 0.05) ? [sr / mid, sg / mid, sb / mid] : null,
    // Gaussian noise of spread s gives a median difference of about 0.75s.
    noise: point(diffs, n, 0.5) / 0.75,
  };
}

/**
 * Per-channel tables (256 in, 256 out) that even a frame out before the
 * look goes on, from frameStats. Each part only acts on a frame that needs
 * it, so a well-exposed photo goes through as it was and keeps its own
 * light (a warm shop window, a cool glass):
 * - a strong colour cast is pulled back to a mild one, along the warm-cool
 *   line (lamps) more than the green-magenta one (party lights, or a field
 *   of grass that isn't a cast at all); a mild cast is left alone;
 * - a hazy frame's blacks are deepened, and a dim one's brightest parts
 *   brought up toward white, within limits, so it isn't stretched into
 *   noise; nothing is ever darkened;
 * - a clearly underexposed photo's middle is lifted a little, but not with
 *   the flash, whose dark backgrounds are the point, and not so far that a
 *   night out stops looking like night.
 * Returns { luts: [r, g, b], gain, gamma, wb }.
 */
export function evenOut(stats, { flash = false } = {}) {
  // Hazy (smoke, a fogged lens): no true black anywhere.
  const black = stats.black > 24 ? Math.min(stats.black, 48) * 0.6 : 0;
  const white = Math.max(stats.white, flash ? 150 : 120);
  const gain = Math.max(1, Math.min(flash ? 1.8 : 2.4, 245 / Math.max(1, white - black)));
  const middle = clamp01(((stats.median - black) * gain) / 255);
  const target = 0.3;
  const gamma = flash || middle >= 0.22 || middle <= 0.01 ? 1 : Math.max(0.75, Math.log(target) / Math.log(middle));
  let wb = [1, 1, 1];
  if (stats.cast) {
    const mean = stats.cast;
    const y = (mean[0] + mean[1] + mean[2]) / 3;
    const d = mean.map((v) => v - y);
    const s2 = Math.SQRT2;
    const s6 = Math.sqrt(6);
    // The cast as warm-cool and green-magenta parts. Up to MILD of each is
    // the light's own character and stays; beyond it, most is taken out.
    const MILD = 18;
    const pull = (v, k) => (Math.abs(v) <= MILD ? v : Math.sign(v) * (MILD + (Math.abs(v) - MILD) * (1 - k)));
    const warmth = pull((d[0] - d[2]) / s2, flash ? 0.5 : 0.65);
    const green = pull((-d[0] + 2 * d[1] - d[2]) / s6, flash ? 0.3 : 0.4);
    const want = [y + warmth / s2 - green / s6, y + (2 * green) / s6, y - warmth / s2 - green / s6];
    wb = want.map((v, c) => Math.min(1.4, Math.max(0.72, v / Math.max(1, mean[c]))));
  }
  const luts = wb.map((k) => {
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) lut[v] = Math.round(255 * clamp01(((v * k - black) * gain) / 255) ** gamma);
    return lut;
  });
  return { luts, gain, gamma, wb };
}

/** Puts the tables from evenOut through RGBA pixels, in place. */
export function applyTables(px, [r, g, b]) {
  for (let i = 0; i < px.length; i += 4) {
    px[i] = r[px[i]];
    px[i + 1] = g[px[i + 1]];
    px[i + 2] = b[px[i + 2]];
  }
  return px;
}

/**
 * Takes the phone's colour noise out (the coloured speckle of a dim photo),
 * in place: each pixel keeps its own brightness, and by `amount` (0 to 1)
 * takes its colour from `small`, a soft copy of the photo `sw` x `sh` big.
 * Detail lives in the brightness, so nothing sharp is lost.
 */
export function quietColour(px, width, height, small, sw, sh, amount) {
  if (!(amount > 0)) return px;
  const kx = sw / width;
  const ky = sh / height;
  for (let y = 0; y < height; y++) {
    const fy = Math.min(sh - 1.001, Math.max(0, (y + 0.5) * ky - 0.5));
    const y0 = fy | 0;
    const ty = fy - y0;
    for (let x = 0; x < width; x++) {
      const fx = Math.min(sw - 1.001, Math.max(0, (x + 0.5) * kx - 0.5));
      const x0 = fx | 0;
      const tx = fx - x0;
      const a = (y0 * sw + x0) * 4;
      const b = a + sw * 4;
      const w00 = (1 - tx) * (1 - ty);
      const w10 = tx * (1 - ty);
      const w01 = (1 - tx) * ty;
      const w11 = tx * ty;
      const cr = small[a] * w00 + small[a + 4] * w10 + small[b] * w01 + small[b + 4] * w11;
      const cg = small[a + 1] * w00 + small[a + 5] * w10 + small[b + 1] * w01 + small[b + 5] * w11;
      const cb = small[a + 2] * w00 + small[a + 6] * w10 + small[b + 2] * w01 + small[b + 6] * w11;
      const cl = luma(cr, cg, cb);
      const i = (y * width + x) * 4;
      const l = luma(px[i], px[i + 1], px[i + 2]);
      px[i] = l + (px[i] - l) * (1 - amount) + (cr - cl) * amount;
      px[i + 1] = l + (px[i + 1] - l) * (1 - amount) + (cg - cl) * amount;
      px[i + 2] = l + (px[i + 2] - l) * (1 - amount) + (cb - cl) * amount;
    }
  }
  return px;
}

/**
 * Crispness back for an enlarged photo, in place: brightness only (so colour
 * edges don't fringe), `amount` of its difference from a blur `radius`
 * pixels wide. Tiny differences are left alone, so flat areas, and any
 * noise in them, aren't sharpened.
 */
export function sharpen(px, width, height, radius, amount) {
  const lum = new Float32Array(width * height);
  for (let i = 0, j = 0; j < lum.length; i += 4, j++) lum[j] = luma(px[i], px[i + 1], px[i + 2]);
  const soft = boxBlur(lum, width, height, radius);
  for (let i = 0, j = 0; j < lum.length; i += 4, j++) {
    const d = (lum[j] - soft[j]) * amount;
    const k = d * Math.min(1, Math.abs(d) / 3);
    px[i] += k;
    px[i + 1] += k;
    px[i + 2] += k;
  }
  return px;
}

/**
 * The same RGBA pixels very slightly blurred (a 3x3 binomial kernel, about
 * 0.7 px), for taking off a phone's edge sharpening.
 */
export function softCopy(px, width, height) {
  const out = new Uint8ClampedArray(px.length);
  const len = width * 4;
  // Each row blurred across, three at a time: the one above, this one and the one below.
  const across = (y, row) => {
    const at = y * len;
    for (let x = 0; x < width; x++) {
      const i = x * 4;
      const l = at + Math.max(0, x - 1) * 4;
      const r = at + Math.min(width - 1, x + 1) * 4;
      row[i] = (px[l] + 2 * px[at + i] + px[r]) / 4;
      row[i + 1] = (px[l + 1] + 2 * px[at + i + 1] + px[r + 1]) / 4;
      row[i + 2] = (px[l + 2] + 2 * px[at + i + 2] + px[r + 2]) / 4;
    }
    return row;
  };
  let here = across(0, new Float32Array(len));
  let above = here.slice();
  let below = new Float32Array(len);
  for (let y = 0; y < height; y++) {
    if (y < height - 1) across(y + 1, below); else below.set(here);
    const at = y * len;
    for (let i = 0; i < len; i += 4) {
      out[at + i] = (above[i] + 2 * here[i] + below[i]) / 4;
      out[at + i + 1] = (above[i + 1] + 2 * here[i + 1] + below[i + 1]) / 4;
      out[at + i + 2] = (above[i + 2] + 2 * here[i + 2] + below[i + 2]) / 4;
      out[at + i + 3] = px[at + i + 3];
    }
    [above, here, below] = [here, below, above];
  }
  return out;
}

/**
 * An old lens's colour fringe, in place: red pushed outward and blue pulled
 * inward, by nothing in the middle and up to `most` pixels in the corners.
 */
export function lensFringe(px, width, height, most = 1) {
  const src = px.slice();
  const cx = (width - 1) / 2;
  const cy = (height - 1) / 2;
  const maxD = Math.hypot(cx, cy);
  const sample = (fx, fy, ch) => {
    const x0 = Math.max(0, Math.min(width - 2, fx | 0));
    const y0 = Math.max(0, Math.min(height - 2, fy | 0));
    const tx = Math.max(0, Math.min(1, fx - x0));
    const ty = Math.max(0, Math.min(1, fy - y0));
    const a = (y0 * width + x0) * 4 + ch;
    return (src[a] * (1 - tx) + src[a + 4] * tx) * (1 - ty) + (src[a + width * 4] * (1 - tx) + src[a + width * 4 + 4] * tx) * ty;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const k = (most * (dx * dx + dy * dy)) / (maxD * maxD * maxD);
      const i = (y * width + x) * 4;
      px[i] = sample(cx + dx * (1 - k), cy + dy * (1 - k), 0);
      px[i + 2] = sample(cx + dx * (1 + k), cy + dy * (1 + k), 2);
    }
  }
  return px;
}

/** A blur close to a Gaussian (three box passes), in place of canvas filters Safari lacks. */
function boxBlur(src, w, h, r) {
  const a = Float32Array.from(src);
  if (r < 1) return a;
  const b = new Float32Array(a.length);
  const k = 1 / (2 * r + 1);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += a[row + Math.min(w - 1, Math.max(0, i))];
      for (let x = 0; x < w; x++) {
        b[row + x] = sum * k;
        sum += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += b[Math.min(h - 1, Math.max(0, i)) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = sum * k;
        sum += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
      }
    }
  }
  return a;
}

// Stamps already made, by text and size: the story editor redraws stickers
// as they're dragged.
const stampLights = new Map();

/**
 * The stamp as light, the way a film camera's date back printed it: LEDs
 * behind the film exposed the digits into it, so they're soft at the edge,
 * hottest in the middle, with a red-orange bleed round them and the film's
 * grain running through. Built a little larger or smaller than asked (sizes
 * step by about 12%) so sizes can share one.
 */
function stampLight(text, height) {
  const h = Math.max(8, Math.round(2 ** (Math.round(Math.log2(height) * 6) / 6)));
  const key = `${text}|${h}`;
  const known = stampLights.get(key);
  if (known) return known;

  const { polys, width } = stampLayout(text, h);
  const pad = Math.ceil(h * 0.6);
  const W = Math.ceil(width) + pad * 2;
  const H = h + pad * 2;
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  let seed = h;
  for (const ch of text) seed = (seed * 31 + ch.charCodeAt(0)) % 100000;
  const rand = rng(seed);
  ctx.fillStyle = "#fff";
  for (const p of polys) {
    // No two LEDs quite as bright as each other.
    ctx.globalAlpha = 0.84 + 0.16 * rand();
    ctx.beginPath();
    ctx.moveTo(pad + p[0], pad + p[1]);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(pad + p[i], pad + p[i + 1]);
    ctx.closePath();
    ctx.fill();
  }
  const img = ctx.getImageData(0, 0, W, H);
  const px = img.data;
  const lit = new Float32Array(W * H);
  for (let i = 0; i < lit.length; i++) lit[i] = px[i * 4 + 3] / 255;
  const body = boxBlur(lit, W, H, Math.round(h * 0.028));
  const bleed = boxBlur(lit, W, H, Math.round(h * 0.2));
  for (let i = 0; i < lit.length; i++) {
    const s = body[i];
    const b = Math.min(1, bleed[i] * 1.6);
    const hot = s > 0.5 ? ((s - 0.5) / 0.5) ** 1.4 * 0.7 : 0;
    // Each colour as light, combined the way exposures add on film.
    const grain = 1 + (rand() + rand() + rand() - 1.5) * 0.3;
    const r = (1 - (1 - s) * (1 - hot) * (1 - b * 0.55)) * grain;
    const g = (1 - (1 - s * 0.6) * (1 - hot * 0.85) * (1 - b * 0.18)) * grain;
    const bl = (1 - (1 - s * 0.14) * (1 - hot * 0.55) * (1 - b * 0.04)) * grain;
    const a = Math.min(1, Math.max(r, g, bl));
    const j = i * 4;
    if (a <= 0.002) { px[j + 3] = 0; continue; }
    px[j] = (r / a) * 255;
    px[j + 1] = (g / a) * 255;
    px[j + 2] = (bl / a) * 255;
    px[j + 3] = a * 255;
  }
  ctx.putImageData(img, 0, 0);
  const light = { canvas, pad, width, h };
  stampLights.set(key, light);
  if (stampLights.size > 8) stampLights.delete(stampLights.keys().next().value);
  return light;
}

/**
 * Draws a date stamp `height` tall, right-aligned with its bottom at
 * (right, bottom). It's screened on, as light added to what's there: bright
 * over shadows, faint over a bright sky, like the real thing.
 */
export function drawStamp(ctx, text, right, bottom, height) {
  const { canvas, pad, width, h } = stampLight(text, height);
  const f = height / h;
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(canvas, right - (pad + width) * f, bottom - (pad + h) * f, canvas.width * f, canvas.height * f);
  ctx.restore();
}

// Halation: the faint red-orange glow film gets round bright spots, as light
// bounces back through it. Only the brightest parts, blurred by scaling down
// and back up, screened on (which can't push anything past white).
function halation(ctx, canvas, strength) {
  const w = Math.max(8, Math.round(canvas.width / 8));
  const h = Math.max(8, Math.round(canvas.height / 8));
  const small = makeCanvas(w, h);
  const s = small.getContext("2d");
  s.imageSmoothingQuality = "high";
  s.drawImage(canvas, 0, 0, w, h);
  const img = s.getImageData(0, 0, w, h);
  const p = img.data;
  for (let i = 0; i < p.length; i += 4) {
    const lum = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
    const k = Math.min(1, Math.max(0, lum - 205) / 50);
    p[i] *= k; p[i + 1] *= k * 0.55; p[i + 2] *= k * 0.35;
  }
  s.putImageData(img, 0, 0);
  const mid = makeCanvas(Math.round(canvas.width / 4), Math.round(canvas.height / 4));
  const m = mid.getContext("2d");
  m.imageSmoothingQuality = "high";
  m.drawImage(small, 0, 0, mid.width, mid.height);
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  ctx.globalAlpha = strength;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(mid, 0, 0, canvas.width, canvas.height);
  ctx.restore();
  small.width = small.height = mid.width = mid.height = 0;
}

// The picture a cheap lens makes away from the middle: soft, a few pixels
// of blur at full size, by scaling down and back up (Safari's canvas has no
// blur filter).
function lensBlur(canvas) {
  const small = makeCanvas(Math.max(1, Math.round(canvas.width / 5)), Math.max(1, Math.round(canvas.height / 5)));
  const s = small.getContext("2d");
  s.imageSmoothingQuality = "high";
  s.drawImage(canvas, 0, 0, small.width, small.height);
  const big = makeCanvas(canvas.width, canvas.height);
  const b = big.getContext("2d", { willReadFrequently: true });
  b.imageSmoothingQuality = "high";
  b.drawImage(small, 0, 0, big.width, big.height);
  const { data } = b.getImageData(0, 0, big.width, big.height);
  small.width = small.height = big.width = big.height = 0;
  return data;
}

// A breath between the heavy steps, so taps and the viewfinder's controls
// get a turn while a shot develops, and a wait while another shot is being
// timed to its flash (lib/camera/flashSync.js).
const breathe = () => new Promise((resolve) => setTimeout(resolve, 0)).then(backgroundTurn);

/** A soft copy of a canvas, `1 / factor` its size, as RGBA pixels: { px, w, h }. */
function softSmall(canvas, factor) {
  const w = Math.max(2, Math.round(canvas.width / factor));
  const h = Math.max(2, Math.round(canvas.height / factor));
  // Halved first, then the rest of the way, so each pixel is a fair average.
  const half = makeCanvas(Math.max(2, Math.round(canvas.width / 2)), Math.max(2, Math.round(canvas.height / 2)));
  const hc = half.getContext("2d");
  hc.imageSmoothingQuality = "high";
  hc.drawImage(canvas, 0, 0, half.width, half.height);
  const small = makeCanvas(w, h);
  const sc = small.getContext("2d", { willReadFrequently: true });
  sc.imageSmoothingQuality = "high";
  sc.drawImage(half, 0, 0, w, h);
  const px = sc.getImageData(0, 0, w, h).data;
  half.width = half.height = small.width = small.height = 0;
  return { px, w, h };
}

/** A developed photo's small copy, for a roll's grid, at most this big. */
const THUMB_SIDE = 640;

function smallCopy(canvas) {
  const k = THUMB_SIDE / Math.max(canvas.width, canvas.height);
  // Halved on the way, so each pixel is a fair average.
  const half = makeCanvas(Math.round(canvas.width / 2), Math.round(canvas.height / 2));
  const small = makeCanvas(Math.round(canvas.width * k), Math.round(canvas.height * k));
  for (const [from, to] of [[canvas, half], [half, small]]) {
    const ctx = to.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(from, 0, 0, to.width, to.height);
  }
  half.width = half.height = 0;
  return toJpeg(small, 0.82).finally(() => { small.width = small.height = 0; });
}

/**
 * Develops a frame (a <video>, <canvas> or ImageBitmap, cropped to `crop`)
 * into a Rolls JPEG Blob, always 2048 px on the long side: a smaller crop
 * (zoomed in, or a camera that sends less) is enlarged smoothly and
 * sharpened back, so every photo is full size with the grain on a clean
 * picture. `thumb` is a small copy. `flash` is whether the flash lit it: the
 * compact's look with it, film's without. `mono` makes it black and white,
 * date stamp and all.
 * Every canvas it makes is emptied once it's done with: Safari only frees
 * canvas memory slowly, and a run of shots could use up what it allows,
 * after which drawing fails.
 */
export async function developFrame(source, crop, { flash = true, mirrored = false, date = new Date(), mono = false } = {}) {
  const scale = OUTPUT_LONG_SIDE / Math.max(crop.w, crop.h);
  const width = Math.round(crop.w * scale);
  const height = Math.round(crop.h * scale);
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (mirrored) { ctx.translate(width, 0); ctx.scale(-1, 1); }
  ctx.drawImage(source, crop.x, crop.y, crop.w, crop.h, 0, 0, width, height);
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  try {
    const img = ctx.getImageData(0, 0, width, height);
    const px = img.data;
    await breathe();
    // Evened out first, so the look lands the same whatever the light.
    const stats = frameStats(px, width, height);
    const even = evenOut(stats, { flash });
    applyTables(px, even.luts);
    await breathe();
    // The phone's colour speckle off, more the noisier the frame (and the
    // more it was brightened).
    ctx.putImageData(img, 0, 0);
    const small = softSmall(canvas, 4);
    const noise = stats.noise * even.gain;
    quietColour(px, width, height, small.px, small.w, small.h, 0.85 * clamp01((noise - 2) / 4));
    await breathe();
    // Enlarged frames get their crispness back; full-size ones keep the
    // phone's own detail, softened a touch below.
    // Gently: enough to undo the enlarging, never the crunchy digital edge.
    if (scale > 1.15) sharpen(px, width, height, Math.max(1, Math.round(scale * 0.8)), Math.min(0.7, 0.32 * scale));
    lensFringe(px, width, height, 1);
    ctx.putImageData(img, 0, 0);
    await breathe();
    const blur = lensBlur(canvas);
    await breathe();
    const soft = softCopy(px, width, height);
    await breathe();
    const soften = scale <= 1.05 ? 0.7 : scale >= 1.3 ? 0 : (0.7 * (1.3 - scale)) / 0.25;
    gradePixels(px, soft, width, height, { flash, seed: date.getTime() % 100000, blur, soften, edges: scale > 1.15 ? 0.6 : 0.85 });
    ctx.putImageData(img, 0, 0);
    await breathe();
    halation(ctx, canvas, flash ? 0.14 : 0.16);

    const stamp = Math.round(height * 0.045);
    drawStamp(ctx, stampText(date), width - Math.round(width * 0.05), height - Math.round(height * 0.045), stamp);
    if (mono) {
      await breathe();
      const done = ctx.getImageData(0, 0, width, height);
      toMono(done.data);
      ctx.putImageData(done, 0, 0);
    }

    const blob = await toJpeg(canvas, JPEG_QUALITY);
    return { blob, thumb: await smallCopy(canvas), width, height };
  } finally {
    canvas.width = canvas.height = 0;
  }
}

/**
 * The same, from a JPEG of what the camera saw: { photo, thumb, width,
 * height }, the pictures as JPEG bytes.
 */
export async function developJpeg(jpeg, look) {
  const frame = await createImageBitmap(new Blob([jpeg], { type: "image/jpeg" }));
  try {
    const { blob, thumb, width, height } = await developFrame(frame, { x: 0, y: 0, w: frame.width, h: frame.height }, look);
    return { photo: await blob.arrayBuffer(), thumb: await thumb.arrayBuffer(), width, height };
  } finally {
    frame.close();
  }
}

/**
 * Black-and-white film: the picture as panchromatic film sees it (a touch
 * more red, like a yellow filter, so skies darken and skin stays smooth),
 * with the extra contrast of a classic black-and-white film. The grain is
 * already in the brightness.
 */
export function toMono(px) {
  for (let i = 0; i < px.length; i += 4) {
    const l = 0.34 * px[i] + 0.55 * px[i + 1] + 0.11 * px[i + 2];
    px[i] = px[i + 1] = px[i + 2] = 128 + (l - 128) * 1.15;
  }
  return px;
}

/** The crop of a `vw` x `vh` frame that fills `aspect` (width / height), centred. */
export function centreCrop(vw, vh, aspect) {
  let w = vw;
  let h = vh;
  if (vw / vh > aspect) w = vh * aspect; else h = vw / aspect;
  return { x: Math.round((vw - w) / 2), y: Math.round((vh - h) / 2), w: Math.round(w), h: Math.round(h) };
}
