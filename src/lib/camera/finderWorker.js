// Finds who's in roll photos in a worker (see finder.ts).
import { doJobs } from "@/lib/jobWorker";
import { openFinder, whoIsIn } from "./peopleFinder";

// With no `frame`, it only gets ready for one.
doJobs(async ({ frame, mirrored }) => {
  if (!frame) await openFinder();
  const who = frame ? await whoIsIn(frame, { mirrored }) : null;
  return { done: who, transfer: who ? who.looks.map(({ mask }) => mask.buffer) : [] };
});
