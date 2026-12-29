// The phone's own flash, for a roll camera shot. No filter makes light, so
// this is what makes a Rolls photo look like a flash photo: the light on
// people's faces is real.
//
// Browsers can take a still with the flash through ImageCapture: Chrome on
// Android, and Safari and the iPhone app from iOS 18.4. Anywhere else this
// gives back null, and the camera uses the torch instead.

import { blur } from "./filmLook";

const WAIT = 4500; // a phone meters, fires and saves in a second or two
const LONG_SIDE = 2048; // as much as a Rolls photo keeps
const failed = new WeakSet(); // cameras that couldn't, so later shots don't wait to find out again

/** Whether `track` has a flash that a web page can fire. */
export async function hasFlash(track, camera) {
  const able = await camera.getPhotoCapabilities().catch(() => null);
  const modes = able?.fillLightMode || [];
  // Asking Android for a flash it hasn't listed is an error. iPhones don't list
  // theirs, but one with a torch has a flash (it's the same light).
  return modes.length ? modes.includes("flash") : Boolean(track.getCapabilities?.().torch);
}

// Evens the light out of a small grey picture, leaving its shapes: a room
// looks nothing like itself once a flash has lit it, but the shapes are the same.
function shapes(grey, w, h) {
  const size = Math.max(w, h) * 0.07;
  const mean = blur(grey, w, h, size);
  const rough = blur(grey.map((v, i) => (v - mean[i]) ** 2), w, h, size);
  let sum = 0;
  const out = grey.map((v, i) => { const s = (v - mean[i]) / Math.sqrt(rough[i] + 9); sum += s; return s; });
  const average = sum / out.length;
  let power = 0;
  for (let i = 0; i < out.length; i++) { out[i] -= average; power += out[i] * out[i]; }
  const k = 1 / Math.sqrt(power || 1);
  for (let i = 0; i < out.length; i++) out[i] *= k;
  return out;
}

/**
 * Where in a photo `seen` is. Both are small grey pictures ({ grey, w, h });
 * `share` is how much of the photo's long side `seen` should cover if the
 * photo sees exactly as much as the video did; `held` is how far the screen has
 * turned (90 or 270, else 0). Gives how far to turn the photo clockwise to
 * stand it up, and the share it really covers: iPhones hand over photos
 * without saying which way up the phone was, and a photo can see wider than
 * the video. `sure` is false when nothing matched and it's a best guess.
 */
export function lineUp(photo, seen, share, held = 0) {
  const upright = seen.h >= seen.w;
  const target = shapes(seen.grey, seen.w, seen.h);
  const patch = new Float32Array(seen.w * seen.h);
  const fits = (turn, s) => {
    const [pw, ph] = turn % 180 ? [photo.h, photo.w] : [photo.w, photo.h];
    const long = Math.max(pw, ph) * s; // of `seen`, in the photo
    const k = long / Math.max(seen.w, seen.h);
    return seen.w * k <= pw * 1.01 && seen.h * k <= ph * 1.01 ? { pw, ph, k } : null;
  };
  // How well they match: 1 is the same shapes, 0 nothing alike.
  const score = (turn, m, nudges) => {
    const fit = fits(turn, share * m);
    if (!fit) return -1;
    const { pw, ph, k } = fit;
    let best = -1;
    for (const [ox, oy] of nudges) {
      for (let y = 0; y < seen.h; y++) for (let x = 0; x < seen.w; x++) {
        const u = pw / 2 + (x + 0.5 - seen.w / 2 + ox) * k;
        const v = ph / 2 + (y + 0.5 - seen.h / 2 + oy) * k;
        const [px, py] = turn === 0 ? [u, v] : turn === 90 ? [v, photo.h - u] : turn === 180 ? [photo.w - u, photo.h - v] : [photo.w - v, u];
        const ix = Math.max(0, Math.min(photo.w - 1, px | 0));
        const iy = Math.max(0, Math.min(photo.h - 1, py | 0));
        patch[y * seen.w + x] = photo.grey[iy * photo.w + ix];
      }
      const shape = shapes(patch, seen.w, seen.h);
      let sum = 0;
      for (let i = 0; i < shape.length; i++) sum += shape[i] * target[i];
      if (sum > best) best = sum;
    }
    return best - 0.2 * Math.abs(Math.log(m)); // the same view as the video, unless it's clearly not
  };
  // A hand moves a little between the two, so look a little to each side too.
  const around = [[0, 0], [-2, 0], [2, 0], [0, -2], [0, 2]];
  let found = { turn: 0, m: 1, score: -1 };
  const consider = (turn, m) => { const got = score(turn, m, around); if (got > found.score) found = { turn, m, score: got }; };
  for (const turn of [0, 90, 180, 270]) for (const m of [1, 0.94, 0.88, 0.82, 0.76, 0.7, 0.64, 1.06, 1.12, 1.18, 1.24]) consider(turn, m);
  const { turn: way, m: rough } = found;
  for (const by of [-0.045, -0.03, -0.015, 0.015, 0.03, 0.045]) consider(way, rough + by);
  if (found.score >= 0.25) return { turn: found.turn, share: share * found.m, sure: true };
  // Too dark or too plain to tell. A photo on its side is the sensor's own way
  // up: a quarter turn for a phone held upright, or back from one if it wasn't.
  const turn = upright === (photo.h >= photo.w) ? 0 : held === 90 ? 270 : 90;
  let m = 1;
  while (!fits(turn, share * m) && m > 0.1) m *= 0.98;
  return { turn, share: share * m, sure: false };
}

const small = (source, width, height, long) => {
  const k = long / Math.max(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(8, Math.round(width * k));
  canvas.height = Math.max(8, Math.round(height * k));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const grey = new Float32Array(canvas.width * canvas.height);
  for (let i = 0; i < grey.length; i++) grey[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  return { grey, w: canvas.width, h: canvas.height };
};

/**
 * Takes a photo with the phone's flash and gives back a canvas showing what
 * `seen` shows (a small canvas of what's in the viewfinder), or null if the
 * flash can't be fired here. `share` is how much of the video's long side
 * `seen` covers, and `held` how far the screen has turned.
 */
export async function flashPhoto(track, seen, share, held = 0) {
  if (!track || track.readyState !== "live" || failed.has(track) || typeof ImageCapture === "undefined") return null;
  let photo = null;
  let timer = 0;
  try {
    const camera = new ImageCapture(track);
    if (!(await hasFlash(track, camera))) return null;
    const blob = await Promise.race([
      camera.takePhoto({ fillLightMode: "flash" }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("The flash took too long")), WAIT); }),
    ]);
    photo = await createImageBitmap(blob);
    const where = lineUp(small(photo, photo.width, photo.height, 160), small(seen, seen.width, seen.height, 56), share, held);
    const [pw, ph] = where.turn % 180 ? [photo.height, photo.width] : [photo.width, photo.height];
    // Photo pixels to a pixel of `seen`, never reaching past the photo's edges.
    const k = Math.min((Math.max(pw, ph) * where.share) / Math.max(seen.width, seen.height), pw / seen.width, ph / seen.height);
    const long = k * Math.max(seen.width, seen.height);
    const f = Math.min(1, LONG_SIDE / long);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(seen.width * k * f);
    canvas.height = Math.round(seen.height * k * f);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((where.turn * Math.PI) / 180);
    ctx.scale(f, f);
    ctx.drawImage(photo, -photo.width / 2, -photo.height / 2);
    return canvas;
  } catch {
    failed.add(track);
    return null;
  } finally {
    clearTimeout(timer);
    photo?.close?.();
  }
}
