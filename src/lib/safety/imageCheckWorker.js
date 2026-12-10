// Runs the image check in a worker (see imageCheck.js).
import { doJobs } from "@/lib/jobWorker";
import { ask, LOOK_SIDE, openClassifier } from "./classifier";

let once = null;

// `picture` is a file or an ImageBitmap, or left out to get ready for one.
// The answer is null for a file that can't be read here.
doJobs(async ({ picture }) => {
  // On the graphics chip or not at all: without it, the page is as quick.
  once ||= openClassifier("webgl");
  const classifier = await once;
  if (!picture) return { done: null, transfer: [] };
  const image = picture instanceof Blob ? await createImageBitmap(picture).catch(() => null) : picture;
  if (!image) return { done: null, transfer: [] };
  const k = Math.min(1, LOOK_SIDE / Math.max(image.width, image.height));
  const small = new OffscreenCanvas(Math.max(1, Math.round(image.width * k)), Math.max(1, Math.round(image.height * k)));
  const g = small.getContext("2d");
  g.imageSmoothingQuality = "high";
  g.drawImage(image, 0, 0, small.width, small.height);
  image.close();
  return { done: await ask(classifier, small), transfer: [] };
});
