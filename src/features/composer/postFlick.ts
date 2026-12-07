import { createPost, deleteCloudMedia, StorageUnavailableError, uploadMedia } from "@/data";
import { markPosted } from "@/lib/safety/moderation";
import { uploadPoster } from "@/lib/videoFile";
import { startUpload, type UploadedPost } from "./uploadJobs";

/** A Flick's post as the composer fills it in: everything but its media, which is added once uploaded. */
export interface FlickFields {
  kind: "short" | "video";
  text: string;
  title: string;
  alt: string;
  mediaType: string;
  media: null;
  location: string;
  duration: number;
  trailerStart: number;
  aiGenerated: boolean;
  topics: string[];
  sensitive: boolean;
  graphic: boolean;
  poll: null;
  gif: null;
  groupId: string | null | undefined;
  visibility: string;
  circleTopic: string;
}

/** What to tell someone when a Flick didn't go up. */
function uploadMessage(err: unknown): string {
  const e = err as { name?: string; code?: string; message?: string } | null;
  if (err instanceof StorageUnavailableError || e?.name === "UnsafeImageError" || e?.name === "UploadError" || /very quickly/.test(e?.message || "")) {
    return e?.message || "";
  }
  if (e?.code === "permission-denied") return "The server turned it down. Try again in a moment.";
  return "Check your connection and try again.";
}

/**
 * Posts a Flick in the background, the way TikTok and Instagram do it: the
 * composer closes straight away and a card shows the progress, then links
 * to the Flick (UploadStatus.jsx). The video, then its cover (the frame at
 * `coverAt` seconds), then the post. What's uploaded is kept between tries,
 * and removed if the post is cancelled. Returns the upload's id.
 */
export function postFlickInBackground({ video, fields, coverAt, cover, label }: {
  video: File;
  fields: FlickFields;
  coverAt: number;
  cover: Blob | null;
  label: string;
}): string {
  let media: { url: string; path: string } | null = null;
  let posterUrl: string | null = null;
  const stopIfCancelled = (signal: AbortSignal) => {
    if (signal.aborted) throw new DOMException("Upload cancelled", "AbortError");
  };
  return startUpload({
    label,
    cover,
    run: async (progress, signal) => {
      try {
        const uploaded = media ?? (media = await uploadMedia(video, (p: number) => progress(Math.round(p * 0.9)), "uploads", { signal }));
        stopIfCancelled(signal);
        progress(92);
        if (posterUrl === null) posterUrl = await uploadPoster(video, coverAt, { signal });
        stopIfCancelled(signal);
        progress(97);
        const post = await createPost({ ...fields, mediaUrl: uploaded.url, mediaPath: uploaded.path, posterUrl: posterUrl ?? "" });
        markPosted("post", fields.text);
        return post as UploadedPost;
      } catch (err) {
        if ((err as Error)?.name === "AbortError") throw err;
        console.error(err);
        throw new Error(uploadMessage(err));
      }
    },
    cleanup: () => {
      if (media) deleteCloudMedia(media.url).catch(() => {});
      if (posterUrl) deleteCloudMedia(posterUrl).catch(() => {});
    },
  });
}
