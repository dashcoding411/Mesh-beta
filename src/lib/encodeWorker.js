// Makes picture files in a worker (see encode.ts).
import { doJobs } from "./jobWorker";

doJobs(async ({ picture, type, quality }) => {
  const canvas = new OffscreenCanvas(picture.width, picture.height);
  canvas.getContext("2d").drawImage(picture, 0, 0);
  picture.close();
  return { done: await canvas.convertToBlob({ type, quality }), transfer: [] };
});
