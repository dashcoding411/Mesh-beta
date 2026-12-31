// The pictures the roll camera works on: how big a photo is, what part of a
// frame goes in it, and canvases to draw them on.

/** The long side of a Rolls photo, in pixels: as much as the camera gives, between these. */
export const LONG_SIDE = 2880;
export const LEAST_SIDE = 2048;

/** Somewhere to draw: a canvas, or in a worker (which has no page) an off-screen one. */
export function makeCanvas(width, height) {
  if (typeof document === "undefined") return new OffscreenCanvas(width, height);
  return Object.assign(document.createElement("canvas"), { width, height });
}

/** A canvas as a JPEG Blob. */
export function toJpeg(canvas, quality) {
  if (canvas.convertToBlob) return canvas.convertToBlob({ type: "image/jpeg", quality });
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't develop the photo"))), "image/jpeg", quality);
  });
}

/**
 * Part of a picture (`crop`) on a canvas of its own, `long` pixels on its long
 * side, and the other way round if it's `mirrored`. Empty it once it's done with
 * (`width = height = 0`): Safari only frees canvas memory slowly, and a run of
 * shots could use up what it allows, after which drawing fails.
 */
export function drawPart(source, crop, long, mirrored = false) {
  const scale = long / Math.max(crop.w, crop.h);
  const canvas = makeCanvas(Math.round(crop.w * scale), Math.round(crop.h * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (mirrored) { ctx.translate(canvas.width, 0); ctx.scale(-1, 1); }
  ctx.drawImage(source, crop.x, crop.y, crop.w, crop.h, 0, 0, canvas.width, canvas.height);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return canvas;
}

/** The crop of a `vw` x `vh` frame that fills `aspect` (width / height), centred. */
export function centreCrop(vw, vh, aspect) {
  let w = vw;
  let h = vh;
  if (vw / vh > aspect) w = vh * aspect; else h = vw / aspect;
  return { x: Math.round((vw - w) / 2), y: Math.round((vh - h) / 2), w: Math.round(w), h: Math.round(h) };
}
