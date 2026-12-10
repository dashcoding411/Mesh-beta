// Makes JPEGs of what the camera saw in a worker (see frame.ts).
import { doJobs } from "@/lib/jobWorker";

doJobs(async ({ picture, quality }) => {
  const canvas = new OffscreenCanvas(picture.width, picture.height);
  canvas.getContext("2d").drawImage(picture, 0, 0);
  picture.close();
  const jpeg = await (await canvas.convertToBlob({ type: "image/jpeg", quality })).arrayBuffer();
  return { done: jpeg, transfer: [jpeg] };
});
