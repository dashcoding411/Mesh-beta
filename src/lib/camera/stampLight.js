// The date stamp as light, for the roll camera's photos (digicam.js) and the
// story editor's sticker (lib/storyCanvas.js). Kept apart from the look, so a
// story doesn't load all of that to print a date.

import { makeCanvas } from "./frame";
import { stampLayout } from "./stamp";

/** Small, fast, seedable random numbers, so a stamp comes out the same each time. */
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
 * hottest in the middle, with a red-orange bleed round them. Built a little
 * larger or smaller than asked (sizes step by about 12%) so sizes can share one.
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
    const uneven = 1 + (rand() + rand() + rand() - 1.5) * 0.08; // never quite flat
    const r = (1 - (1 - s) * (1 - hot) * (1 - b * 0.55)) * uneven;
    const g = (1 - (1 - s * 0.6) * (1 - hot * 0.85) * (1 - b * 0.18)) * uneven;
    const bl = (1 - (1 - s * 0.14) * (1 - hot * 0.55) * (1 - b * 0.04)) * uneven;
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
