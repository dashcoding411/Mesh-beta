// Develops roll photos in a worker (see develop.ts).
import { doJobs } from "@/lib/jobWorker";
import { developJpeg } from "./digicam";

doJobs(async ({ frame, look }) => {
  const made = await developJpeg(frame, look);
  return { done: made, transfer: [made.photo, made.thumb] };
});
