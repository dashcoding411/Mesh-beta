import { useSyncExternalStore } from "react";

// Posts that finish uploading in the background after the composer closes,
// the way TikTok and Instagram do it: a card shows each one's progress, and
// says when it's live (features/composer/UploadStatus.jsx). Kept in memory, so an
// upload lasts as long as the tab; the card asks before the tab is closed.

let jobs = [];
const listeners = new Set();
const emit = () => listeners.forEach((listen) => listen());
const patch = (id, changes) => {
  jobs = jobs.map((j) => (j.id === id ? { ...j, ...changes } : j));
  emit();
};
const find = (id) => jobs.find((j) => j.id === id);

/**
 * Starts an upload. `run(progress, signal)` uploads and creates the post,
 * calling `progress(0 to 100)` as it goes, and resolves to the post; it may
 * throw an Error whose message is shown. `cleanup()` removes anything it
 * uploaded, for when the post is cancelled or given up on. `cover` (a Blob)
 * and `label` ("Flick") are shown on the card. Returns the job's id.
 */
export function startUpload({ label, cover, run, cleanup }) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  jobs = [...jobs, { id, label, cover: cover ? URL.createObjectURL(cover) : "", run, cleanup, state: "uploading", progress: 0 }];
  emit();
  go(id);
  return id;
}

async function go(id) {
  const job = find(id);
  if (!job) return;
  const controller = new AbortController();
  patch(id, { state: "uploading", progress: 0, error: "", startedAt: Date.now(), controller });
  try {
    const post = await job.run((progress) => { if (!controller.signal.aborted) patch(id, { progress }); }, controller.signal);
    if (controller.signal.aborted || !find(id)) return;
    patch(id, { state: "done", progress: 100, post, controller: null });
  } catch (err) {
    if (controller.signal.aborted || !find(id)) return;
    patch(id, { state: "failed", error: err?.message || "It didn't go through. Try again.", controller: null });
  }
}

/** Tries a failed upload again, from where it got to. */
export const retryUpload = (id) => { if (find(id)?.state === "failed") go(id); };

/** Stops an upload (or gives up on a failed one) and removes what it uploaded. */
export function cancelUpload(id) {
  const job = find(id);
  if (!job) return;
  job.controller?.abort();
  if (job.state !== "done") Promise.resolve(job.cleanup?.()).catch(() => {});
  remove(id);
}

/** Hides a finished upload's card. */
export const dismissUpload = (id) => remove(id);

function remove(id) {
  const job = find(id);
  if (job?.cover) URL.revokeObjectURL(job.cover);
  jobs = jobs.filter((j) => j.id !== id);
  emit();
}

const subscribe = (listen) => {
  listeners.add(listen);
  return () => listeners.delete(listen);
};

/** The uploads as they stand. */
export const currentUploads = () => jobs;

/** The uploads, for the cards. */
export function useUploads() {
  return useSyncExternalStore(subscribe, () => jobs, () => jobs);
}
