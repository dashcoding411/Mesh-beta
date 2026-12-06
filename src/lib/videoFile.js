import { isCloudMedia, uploadMedia } from "@/data/uploads.js";

/** Length of a local video file in seconds, or 0 if the browser can't tell. */
export function readDuration(file) {
  return readVideoInfo(file).then((info) => info.duration);
}

/** A local video's length (seconds) and picture size, zeros where the browser can't tell. */
export function readVideoInfo(file) {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    const url = URL.createObjectURL(file);
    const done = (info) => { URL.revokeObjectURL(url); resolve(info); };
    v.onloadedmetadata = () => done({
      duration: Number.isFinite(v.duration) ? v.duration : 0, width: v.videoWidth || 0, height: v.videoHeight || 0,
    });
    v.onerror = () => done({ duration: 0, width: 0, height: 0 });
    v.src = url;
  });
}

/**
 * A JPEG of the frame at `at` seconds, at most `maxSide` pixels on its long
 * side, or null if the browser can't make one. Used for the video's cover:
 * phones (iPhones especially) show no frame for an unplayed video without one.
 */
export function captureFrame(file, at, maxSide = 1280) {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    const url = URL.createObjectURL(file);
    let settled = false;
    const done = (blob) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve(blob);
    };
    setTimeout(() => done(null), 8000);
    v.onloadeddata = () => { v.currentTime = Math.min(at, Math.max(0, (v.duration || 1) - 0.1)); };
    v.onseeked = () => {
      const scale = Math.min(1, maxSide / Math.max(v.videoWidth, v.videoHeight, 1));
      const c = document.createElement("canvas");
      c.width = Math.round(v.videoWidth * scale);
      c.height = Math.round(v.videoHeight * scale);
      if (!c.width || !c.height) return done(null);
      c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
      c.toBlob(done, "image/jpeg", 0.85);
    };
    v.onerror = () => done(null);
    v.src = url;
  });
}

/**
 * Small frames spread evenly through a local video, for choosing its cover:
 * `onFrame(index, dataUrl)` is called as each one is ready. Returns a
 * function that stops early. Frames that can't be made are left out.
 */
export function filmstrip(file, count, onFrame, { height = 120 } = {}) {
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  const url = URL.createObjectURL(file);
  const canvas = document.createElement("canvas");
  let times = [];
  let i = 0;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    v.removeAttribute("src");
    v.load();
    URL.revokeObjectURL(url);
  };
  const next = () => {
    if (stopped) return;
    if (i >= times.length) return stop();
    v.currentTime = times[i];
  };
  v.onloadeddata = () => {
    const d = v.duration || 0;
    if (!d || !v.videoWidth || !v.videoHeight) return stop();
    times = Array.from({ length: count }, (_, k) => Math.min(d - 0.05, ((k + 0.5) / count) * d));
    canvas.height = height;
    canvas.width = Math.max(1, Math.round((height * v.videoWidth) / v.videoHeight));
    next();
  };
  v.onseeked = () => {
    if (stopped) return;
    canvas.getContext("2d").drawImage(v, 0, 0, canvas.width, canvas.height);
    onFrame(i, canvas.toDataURL("image/jpeg", 0.72));
    i += 1;
    next();
  };
  v.onerror = stop;
  v.src = url;
  return stop;
}

/** Uploads a still from the video. Best effort: "" if it can't, and the video still works. */
export async function uploadPoster(file, at, { signal } = {}) {
  try {
    const blob = await captureFrame(file, at);
    if (!blob || signal?.aborted) return "";
    const { url } = await uploadMedia(new File([blob], "poster.jpg", { type: "image/jpeg" }), undefined, "posters", { signal });
    return url.startsWith("https://firebasestorage.googleapis.com/") || isCloudMedia(url) ? url : "";
  } catch {
    return "";
  }
}
