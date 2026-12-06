// Media uploads: Cloud Storage when enabled, otherwise images inline in
// Firestore. Until Storage is on, videos and their posters can go to the
// Cloudflare media Worker instead (cloudflare/media, set VITE_MEDIA_API).
import { auth, loadStorage } from "@/firebase";
import { imageSize, preparePhoto, storeInlineImage, storeInlineImages } from "@/lib/media";
import { assertSafe } from "@/lib/safety/imageCheck";
import { LIMITS } from "@/lib/validate";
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
  && ["v", "r", "p"].some((folder) => url.startsWith(`${MEDIA_API}/${folder}/`));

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
    return uploadToCloud(file, onProgress, "", signal);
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

/**
 * A roll photo: to the Cloudflare Worker at full quality, or stored inline
 * (smaller) where the Worker isn't set up. The caller has already checked it.
 */
export async function uploadRollShot(file) {
  if (!MEDIA_API) return storeInlineImage(file, { maxSide: 1600 });
  return uploadToCloud(file, undefined, "roll");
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
  const stored = await uploadToCloud(upload, onProgress, "photo");
  return { ...stored, ...size };
}

function uploadToCloud(file, onProgress, kind = "", signal) {
  if (file.size > MAX_CLOUD_BYTES) return Promise.reject(new UploadError("Videos can be up to 100 MB for now. Try a shorter clip."));
  return auth.currentUser?.getIdToken().then((token) => new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Upload cancelled", "AbortError"));
    // XHR rather than fetch, for upload progress.
    const xhr = new XMLHttpRequest();
    signal?.addEventListener("abort", () => { xhr.abort(); reject(new DOMException("Upload cancelled", "AbortError")); }, { once: true });
    xhr.open("PUT", `${MEDIA_API}/upload${kind ? `?kind=${kind}` : ""}`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      let body = {};
      try { body = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
      if (xhr.status === 200 && isCloudMedia(body.url)) resolve({ url: body.url, path: body.path });
      // A busy or failing server may answer next time; a refusal won't.
      else reject(Object.assign(new UploadError(body.error || "The upload didn't go through. Try again."), { retryable: xhr.status >= 500 || xhr.status === 429 || xhr.status === 408 }));
    };
    // No connection: worth trying again (the roll camera does, lib/shotQueue.js).
    xhr.onerror = () => reject(Object.assign(new UploadError("The upload didn't go through. Check your connection."), { retryable: true }));
    xhr.send(file);
  })) ?? Promise.reject(new UploadError("Sign in to upload."));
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
