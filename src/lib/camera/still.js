// A full-size photo from the phone's camera for a roll shot, with its real
// flash if that's wanted. The viewfinder's video is smaller and softer than the
// photos a phone can take, and its torch is dimmer than its flash.
//
// Browsers can take one through ImageCapture: Chrome on Android, and Safari and
// the iPhone app from iOS 18.4. Anywhere else, or if it doesn't work out, the
// roll camera takes a frame of the video instead (features/rolls/RollCamera.jsx).

import { isIOS } from "@/lib/install";
import { within } from "@/lib/within";
import { BLACK } from "./flashSync";
import { LONG_SIDE, makeCanvas } from "./frame";
import { blur } from "./look/filters";

const WAIT = 4500; // a phone meters, fires and saves in a second or two
const [WIDE, HIGH] = [4032, 3024]; // 12 megapixels, more than a Rolls photo keeps

const known = new WeakMap(); // what each camera can do, once it's been asked
const failed = new WeakSet(); // cameras that couldn't, so later shots don't wait to find out again

/** The nearest size to `want` a camera can take, from the range it gives. */
export function sizeIn(range, want) {
  if (!range?.max) return undefined;
  const { min = 0, max, step = 1 } = range;
  return Math.min(max, min + Math.round((Math.min(want, max) - min) / (step || 1)) * (step || 1));
}

/** What a camera's photos can do: whether it has a flash, and the settings to take one with. */
export async function photoAbilities(track, camera) {
  const can = await within(1500, camera.getPhotoCapabilities()).catch(() => null);
  const lights = can?.fillLightMode || [];
  // Asking Android for a light it hasn't listed is an error. iPhones don't list
  // theirs, but one with a torch has a flash (it's the same light).
  const flash = lights.length ? lights.includes("flash") : Boolean(track.getCapabilities?.().torch);
  const [imageWidth, imageHeight] = [sizeIn(can?.imageWidth, WIDE), sizeIn(can?.imageHeight, HIGH)];
  return {
    flash,
    // iPhones take the biggest photo their video's size allows, and turn down any other.
    settings: (lit) => ({
      ...(imageWidth && imageHeight && !isIOS() ? { imageWidth, imageHeight } : {}),
      ...(lit ? { fillLightMode: "flash" } : lights.includes("off") ? { fillLightMode: "off" } : {}),
    }),
  };
}

/** Finds out what a camera can do, ahead of its first photo: null if it can't take any here. */
export function askCamera(track) {
  if (!track || track.readyState !== "live" || failed.has(track) || typeof ImageCapture === "undefined") return Promise.resolve(null);
  if (!known.has(track)) {
    known.set(track, (async () => {
      const camera = new ImageCapture(track);
      return { camera, ...(await photoAbilities(track, camera)) };
    })().catch(() => { failed.add(track); return null; }));
  }
  return known.get(track);
}

/** Whether the phone's flash can be fired from here. */
export const canFlash = async (track) => Boolean((await askCamera(track))?.flash);

/**
 * Takes a photo, with the phone's flash if `flash`: a Blob, or null if that
 * can't be done here. Once it has failed, it isn't tried again until the camera's reopened.
 */
export async function takeStill(track, { flash = false } = {}) {
  const can = await askCamera(track);
  if (!can || failed.has(track) || (flash && !can.flash)) return null;
  try {
    return await within(WAIT, can.camera.takePhoto(can.settings(flash)));
  } catch (err) {
    console.warn("The phone couldn't take a photo, so it's a frame of the video.", err);
    failed.add(track);
    return null;
  }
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
 * stand it up, the share it really covers, and whether it's `flipped` (left for
 * right, which only a `front` camera's can be): iPhones hand over photos without
 * saying which way up the phone was, and a photo can see wider than the video.
 * `sure` is false when nothing matched and it's a best guess.
 */
export function lineUp(photo, seen, share, held = 0, front = false) {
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
  const score = (turn, m, flipped, nudges) => {
    const fit = fits(turn, share * m);
    if (!fit) return -1;
    const { pw, ph, k } = fit;
    let best = -1;
    for (const [ox, oy] of nudges) {
      for (let y = 0; y < seen.h; y++) for (let x = 0; x < seen.w; x++) {
        const u = pw / 2 + (flipped ? -1 : 1) * (x + 0.5 - seen.w / 2 + ox) * k;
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
  let found = { turn: 0, m: 1, flipped: false, score: -1 };
  const consider = (turn, m, flipped) => { const got = score(turn, m, flipped, around); if (got > found.score) found = { turn, m, flipped, score: got }; };
  for (const flipped of front ? [false, true] : [false]) for (const turn of [0, 90, 180, 270]) for (const m of [1, 0.94, 0.88, 0.82, 0.76, 0.7, 0.64, 1.06, 1.12, 1.18, 1.24]) consider(turn, m, flipped);
  const { turn: way, m: rough, flipped } = found;
  for (const by of [-0.045, -0.03, -0.015, 0.015, 0.03, 0.045]) consider(way, rough + by, flipped);
  if (found.score >= 0.25) return { turn: found.turn, share: share * found.m, flipped: found.flipped, sure: true };
  // Too dark or too plain to tell. A photo on its side is the sensor's own way
  // up: a quarter turn for a phone held upright, or back from one if it wasn't.
  const turn = upright === (photo.h >= photo.w) ? 0 : held === 90 ? 270 : 90;
  let m = 1;
  while (!fits(turn, share * m) && m > 0.1) m *= 0.98;
  return { turn, share: share * m, flipped: false, sure: false };
}

function small(source, width, height, long) {
  const k = long / Math.max(width, height);
  const canvas = makeCanvas(Math.max(8, Math.round(width * k)), Math.max(8, Math.round(height * k)));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const grey = new Float32Array(canvas.width * canvas.height);
  for (let i = 0; i < grey.length; i++) grey[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  return { grey, w: canvas.width, h: canvas.height };
}

/**
 * The part of a photo (`takeStill`'s) that `seen`, a canvas of what was in the
 * viewfinder, shows: a canvas the same way up, but as big as the photo is there,
 * up to LONG_SIDE. `share` is how much of the video's long side `seen` covers.
 * It's null if the photo's black, or, with `sure`, if there's no telling which way up it goes.
 */
export async function fitStill(blob, seen, share, { held = 0, front = false, sure = false } = {}) {
  let photo = null;
  try {
    photo = await createImageBitmap(blob);
    const whole = small(photo, photo.width, photo.height, 160);
    if (whole.grey.reduce((a, b) => a + b, 0) < BLACK * whole.grey.length) return null;
    const where = lineUp(whole, small(seen, seen.width, seen.height, 56), share, held, front);
    if (sure && !where.sure) return null;
    const [pw, ph] = where.turn % 180 ? [photo.height, photo.width] : [photo.width, photo.height];
    // Photo pixels to a pixel of `seen`, never reaching past the photo's edges.
    const k = Math.min((Math.max(pw, ph) * where.share) / Math.max(seen.width, seen.height), pw / seen.width, ph / seen.height);
    const f = Math.min(1, LONG_SIDE / (k * Math.max(seen.width, seen.height)));
    const canvas = makeCanvas(Math.round(seen.width * k * f), Math.round(seen.height * k * f));
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.translate(canvas.width / 2, canvas.height / 2);
    if (where.flipped) ctx.scale(-1, 1);
    ctx.rotate((where.turn * Math.PI) / 180);
    ctx.scale(f, f);
    ctx.drawImage(photo, -photo.width / 2, -photo.height / 2);
    return canvas;
  } catch (err) {
    console.warn("That photo couldn't be used, so it's a frame of the video.", err);
    return null;
  } finally {
    photo?.close?.();
  }
}
