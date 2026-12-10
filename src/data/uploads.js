// Media uploads: Cloud Storage when enabled, otherwise images inline in
// Firestore. Until Storage is on, videos and their posters can go to the
// Cloudflare media Worker instead (cloudflare/media, set VITE_MEDIA_API).
import { auth, loadStorage } from "@/firebase";
import { imageSize, preparePhoto, storeInlineImage, storeInlineImages } from "@/lib/media";
import { assertSafe } from "@/lib/safety/imageCheck";
import { LIMITS } from "@/lib/validate";
import { within } from "@/lib/within";
import { me } from "./core.js";

// No Storage bucket (Spark plan).
export class StorageUnavailableError extends Error {
  constructor() {
    super(
      "Media uploads aren't enabled yet. Cloud Storage needs the Firebase Blaze plan. " +
        "Strands work fine in the meantime."
    );
    this.name = "StorageUnavailableError";
  }
}

let storageCheck = null;

const MEDIA_API = (import.meta.env.VITE_MEDIA_API || "").replace(/\/$/, "");
// Matches the Worker's 100 MB request limit.
export const MAX_CLOUD_BYTES = 100 * 1024 * 1024;
/** The biggest video that can be posted: the Worker's limit where videos go there. */
export const MAX_VIDEO_BYTES = MEDIA_API ? MAX_CLOUD_BYTES : LIMITS.videoBytes;

/** True for a file on the Cloudflare media Worker. */
export const isCloudMedia = (url) => !!MEDIA_API && typeof url === "string"
  && ["v", "r", "t", "p"].some((folder) => url.startsWith(`${MEDIA_API}/${folder}/`));

/** Whether videos can be posted at all (Cloud Storage, or the Cloudflare Worker). */
export async function videoUploadsAvailable() {
  return !!MEDIA_API || storageAvailable();
}

export function storageAvailable() {
  if (import.meta.env.VITE_STORAGE !== "on") return Promise.resolve(false);
  if (storageCheck) return storageCheck;
  // A missing bucket can make the SDK retry instead of failing, hence the timeout.
  const probe = (async () => {
    try {
      const { getDownloadURL, ref, storage } = await loadStorage();
      await getDownloadURL(ref(storage, `uploads/${me()}/.probe`));
      return true;
    } catch (err) {
      // object-not-found means the bucket exists.
      return err?.code === "storage/object-not-found";
    }
  })();
  storageCheck = Promise.race([
    probe,
    new Promise((res) => setTimeout(() => res(false), 6000)),
  ]);
  return storageCheck;
}

function isBucketMissing(err) {
  const code = err?.code || "";
  return (
    code === "storage/unknown" ||
    code === "storage/bucket-not-found" ||
    code === "storage/project-not-found" ||
    code === "storage/unauthorized"
  );
}

// Every image and video is checked on the device first (lib/safety/imageCheck.js).
/** `signal` (an AbortSignal) stops a video's upload part-way. */
export async function uploadMedia(file, onProgress, folder = "uploads", { signal } = {}) {
  await assertSafe(file);
  const storage = await storageAvailable();
  if (!storage && MEDIA_API && (file.type.startsWith("video/") || folder === "posters")) {
    return uploadToCloud(file, { onProgress, signal });
  }
  // A story photo comes from the story editor's canvas, already sized and clean.
  if (!storage && MEDIA_API && folder === "stories" && file.type.startsWith("image/")) {
    return uploadPhoto(file, onProgress, { asIs: /^image\/(jpeg|webp)$/.test(file.type) });
  }
  if (!storage) {
    if (!file.type.startsWith("image/")) throw new StorageUnavailableError();
    onProgress?.(40);
    // Avatars render at 120px at most.
    const stored = await storeInlineImage(file, folder === "avatars" ? { maxSide: 480 } : {});
    onProgress?.(100);
    return stored;
  }
  return uploadToStorage(file, onProgress, folder, signal);
}

/**
 * Photos for a post (`cloud`) go to the Cloudflare media Worker at up to
 * 2048 px where it's set up. Others (comments, gatherings), and posts
 * without the Worker, are stored inline: smaller, to fit a Firestore document.
 */
export async function uploadPhotos(files, onProgress, { cloud = false } = {}) {
  for (const file of files) await assertSafe(file);
  if (!(await storageAvailable())) {
    if (!cloud || !MEDIA_API) return storeInlineImages(files, onProgress);
    const out = [];
    for (const [i, file] of files.entries()) {
      out.push(await uploadPhoto(file, (p) => onProgress?.(Math.round(((i + p / 100) / files.length) * 100))));
    }
    return out;
  }
  const out = [];
  for (const [i, file] of files.entries()) {
    const size = await imageSize(file).catch(() => ({ width: 0, height: 0 }));
    const stored = await uploadToStorage(file, (p) => onProgress?.(Math.round(((i + p / 100) / files.length) * 100)), "uploads");
    out.push({ ...stored, ...size });
  }
  return out;
}

// Its message is written for people, so the composer shows it as is.
export class UploadError extends Error {
  constructor(message) { super(message); this.name = "UploadError"; }
}

const hex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");

/**
 * A roll photo and its small copy (JPEG bytes): to the Cloudflare Worker at
 * full quality, or stored inline (smaller) where the Worker isn't set up.
 * Resolves to { url, thumb }, the small copy's only if it arrived. The
 * caller has already checked it. Sending the same photo again is safe: it's
 * stored once (the Worker names it by its contents).
 */
export async function uploadRollShot(photo, small) {
  if (!MEDIA_API) return storeInlineImage(new File([photo], "roll.jpg", { type: "image/jpeg" }), { maxSide: 1600 });
  const send = async (bytes, kind) => uploadToCloud(new Blob([bytes], { type: "image/jpeg" }), {
    kind,
    sha256: hex(await crypto.subtle.digest("SHA-256", bytes)),
    patience: 30_000,
  });
  const [main, thumb] = await Promise.all([
    send(photo, "roll"),
    small ? send(small, "thumb").catch(() => null) : null,
  ]);
  return { url: main.url, ...(thumb ? { thumb: thumb.url } : {}) };
}

/** A post or story photo to the Worker's p/ folder: prepared first unless `asIs`. Resolves to { url, path, width, height }. */
async function uploadPhoto(file, onProgress, { asIs = false } = {}) {
  let upload = file;
  let size;
  if (asIs) {
    size = await imageSize(file);
  } else {
    const { blob, width, height } = await preparePhoto(file);
    upload = new File([blob], blob.type === "image/webp" ? "photo.webp" : "photo.jpg", { type: blob.type });
    size = { width, height };
  }
  const stored = await uploadToCloud(upload, { onProgress, kind: "photo" });
  return { ...stored, ...size };
}

/**
 * Sends a file to the Cloudflare Worker. `sha256` (of the file, in hex) names
 * it by its contents, so it can be sent again without a second copy.
 * `patience` gives up if nothing has moved for that long, in ms.
 */
async function uploadToCloud(file, { onProgress, kind = "", signal, sha256, patience } = {}) {
  if (file.size > MAX_CLOUD_BYTES) throw new UploadError("Videos can be up to 100 MB for now. Try a shorter clip.");
  const user = auth.currentUser;
  if (!user) throw new UploadError("Sign in to upload.");
  const token = await (patience ? within(patience, user.getIdToken()) : user.getIdToken());
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Upload cancelled", "AbortError"));
    // XHR rather than fetch, for upload progress.
    const xhr = new XMLHttpRequest();
    signal?.addEventListener("abort", () => { xhr.abort(); reject(new DOMException("Upload cancelled", "AbortError")); }, { once: true });
    xhr.open("PUT", `${MEDIA_API}/upload${kind ? `?kind=${kind}` : ""}`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("Content-Type", file.type);
    if (sha256) xhr.setRequestHeader("X-Content-Sha256", sha256);

    const fail = (message, retryable) => reject(Object.assign(new UploadError(message), { retryable }));
    // Counted in seconds, so time the phone spent locked doesn't count.
    let quiet = 0;
    const watch = patience && setInterval(() => {
      quiet += 1000;
      if (quiet < patience) return;
      xhr.abort();
      fail("The upload stopped part-way. Check your connection.", true);
    }, 1000);
    xhr.onloadend = () => clearInterval(watch);

    xhr.upload.onprogress = (e) => {
      quiet = 0;
      if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      let body = {};
      try { body = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
      if (xhr.status === 200 && isCloudMedia(body.url)) return resolve({ url: body.url, path: body.path });
      // An out-of-date sign-in: a new token for next time.
      if (xhr.status === 401) user.getIdToken(true).catch(() => {});
      // A busy or failing server may answer next time; a refusal won't.
      fail(body.error || "The upload didn't go through. Try again.", xhr.status >= 500 || [401, 408].includes(xhr.status));
    };
    // No connection: worth trying again (the roll camera does, lib/shots/saver.ts).
    xhr.onerror = () => fail("The upload didn't go through. Check your connection.", true);
    xhr.send(file);
  });
}

/** Account deletion: removes every file you uploaded to the Cloudflare Worker. Best effort. */
export async function deleteAllCloudMedia() {
  const uid = auth.currentUser?.uid;
  const token = await auth.currentUser?.getIdToken();
  if (!MEDIA_API || !uid || !token) return;
  await fetch(`${MEDIA_API}/v/${uid}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
}

/** Removes your own file from the Cloudflare Worker. Best effort. */
export async function deleteCloudMedia(url) {
  if (!isCloudMedia(url)) return;
  const token = await auth.currentUser?.getIdToken();
  if (!token) return;
  await fetch(url, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
}

async function uploadToStorage(file, onProgress, folder, signal) {
  const { getDownloadURL, ref, storage, uploadBytesResumable } = await loadStorage();
  const uid = me();
  const safeName = file.name.replace(/[^\w.-]/g, "_").slice(-80);
  const path = `${folder}/${uid}/${Date.now()}-${safeName}`;
  const task = uploadBytesResumable(ref(storage, path), file, { contentType: file.type });
  signal?.addEventListener("abort", () => task.cancel(), { once: true });
  return new Promise((resolve, reject) => {
    task.on(
      "state_changed",
      (snap) => onProgress?.(Math.round((snap.bytesTransferred / snap.totalBytes) * 100)),
      (err) => reject(isBucketMissing(err) ? new StorageUnavailableError() : err),
      async () => {
        const url = await getDownloadURL(task.snapshot.ref);
        resolve({ url, path });
      }
    );
  });
}
