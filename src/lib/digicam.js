// The roll camera's darkroom, the canvas side: takes a frame, develops it
// (`filmLook.js` has the look), prints the date stamp and makes the JPEG. It's
// baked in at capture, so a photo looks the same wherever it's shared.

import { developPixels, filmTable } from "./filmLook";
import { stampLayout, stampText } from "./stamp";

export const OUTPUT_LONG_SIDE = 2048;
export const JPEG_QUALITY = 0.92;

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
 * hottest in the middle, with a red-orange bleed round them. Built a little larger or smaller than asked (sizes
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
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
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

/** Gets the film ready, so the first shot doesn't wait for it. */
export const loadFilm = () => { filmTable(); };

/**
 * Develops a frame (a <video> or <canvas>, cropped to `crop`) into a Rolls
 * JPEG Blob at up to 2048 px on the long side. `flash` is whether the camera's
 * flash was on (off keeps the film colour with much less of the flash's light),
 * and `fired` whether the phone's own flash lit the photo.
 */
export async function developFrame(source, crop, { flash = true, fired = false, mirrored = false, date = new Date() } = {}) {
  const scale = Math.min(1, OUTPUT_LONG_SIDE / Math.max(crop.w, crop.h));
  const width = Math.round(crop.w * scale);
  const height = Math.round(crop.h * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  if (mirrored) { ctx.translate(width, 0); ctx.scale(-1, 1); }
  ctx.drawImage(source, crop.x, crop.y, crop.w, crop.h, 0, 0, width, height);
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  const img = ctx.getImageData(0, 0, width, height);
  developPixels(img.data, width, height, { flash, fired });
  ctx.putImageData(img, 0, 0);

  const stamp = Math.round(height * 0.045);
  drawStamp(ctx, stampText(date), width - Math.round(width * 0.05), height - Math.round(height * 0.045), stamp);

  const blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't develop the photo"))), "image/jpeg", JPEG_QUALITY));
  canvas.width = 0; // iPhones are slow to give a canvas's memory back otherwise
  return { blob, width, height };
}

/** The crop of a `vw` x `vh` frame that fills `aspect` (width / height), centred. */
export function centreCrop(vw, vh, aspect) {
  let w = vw;
  let h = vh;
  if (vw / vh > aspect) w = vh * aspect; else h = vw / aspect;
  return { x: Math.round((vw - w) / 2), y: Math.round((vh - h) / 2), w: Math.round(w), h: Math.round(h) };
}
