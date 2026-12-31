// The roll camera's darkroom: takes a frame, has it lit and developed (the look
// is in look/flash.js), prints the date stamp, and makes the JPEG and its small
// copy. It's baked in, so a photo looks the same wherever it's shared.
//
// Shots are developed in the background, one at a time (develop.ts), so the
// next one never waits for it.

import { drawPart, LEAST_SIDE, LONG_SIDE, makeCanvas, toJpeg } from "./frame";
import { backgroundTurn } from "./flashSync";
import { develop } from "./look/flash";
import { stampText } from "./stamp";
import { drawStamp } from "./stampLight";

export const JPEG_QUALITY = 0.94;

// A breath between the heavy steps, so taps and the viewfinder's controls
// get a turn while a shot develops, and a wait while another shot is being
// timed to its flash (flashSync.ts).
const breathe = () => new Promise((resolve) => setTimeout(resolve, 0)).then(backgroundTurn);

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
  return toJpeg(small, 0.85).finally(() => { small.width = small.height = 0; });
}

/**
 * Develops a frame (a <video>, <canvas> or ImageBitmap, cropped to `crop`) into
 * a Rolls JPEG Blob, `blob`, and a small copy, `thumb`. It's as big as the
 * camera gave, up to LONG_SIDE; a small crop (zoomed in, or an old camera) is
 * enlarged to LEAST_SIDE. `flash` is true to light people as a flash would,
 * "real" if the phone's own light just did, or false to leave the light as it
 * was. `who` is who's in it (finder.ts), which the flash needs. `mono` makes it
 * black and white, date stamp and all.
 */
export async function developFrame(source, crop, { flash = true, mirrored = false, date = new Date(), mono = false, who = null } = {}) {
  const long = Math.min(LONG_SIDE, Math.max(LEAST_SIDE, crop.w, crop.h));
  const canvas = drawPart(source, crop, long, mirrored);
  const { width, height } = canvas;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  try {
    const img = ctx.getImageData(0, 0, width, height);
    await breathe();
    develop(img.data, width, height, who, { flash });
    ctx.putImageData(img, 0, 0);
    await breathe();
    const stamp = Math.round(height * 0.045);
    drawStamp(ctx, stampText(date), width - Math.round(width * 0.05), height - stamp, stamp);
    if (mono) {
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
 * @param {ArrayBuffer} jpeg
 * @param {import("./develop").Look} look
 * @param {import("./finder").Who | null} who
 */
export async function developJpeg(jpeg, look, who = null) {
  const frame = await createImageBitmap(new Blob([jpeg], { type: "image/jpeg" }));
  try {
    const { blob, thumb, width, height } = await developFrame(frame, { x: 0, y: 0, w: frame.width, h: frame.height }, { ...look, who });
    return { photo: await blob.arrayBuffer(), thumb: await thumb.arrayBuffer(), width, height };
  } finally {
    frame.close();
  }
}

/**
 * Black-and-white film: the picture as panchromatic film sees it (a touch
 * more red, like a yellow filter, so skies darken and skin stays smooth),
 * with the extra contrast of a classic black-and-white film.
 */
export function toMono(px) {
  for (let i = 0; i < px.length; i += 4) {
    const l = 0.34 * px[i] + 0.55 * px[i + 1] + 0.11 * px[i + 2];
    px[i] = px[i + 1] = px[i + 2] = 128 + (l - 128) * 1.15;
  }
  return px;
}
