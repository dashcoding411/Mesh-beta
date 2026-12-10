// What the camera saw, as a JPEG to keep until it's developed (develop.ts).
//
// Chrome makes a page's JPEGs only once it thinks the page is idle, which
// with a viewfinder running takes it up to a second, and the camera doesn't
// say TAKEN until a shot is kept. In a worker it doesn't wait. (Safari never
// does, so iPhones have no need of one.)
import { isIOS } from "@/lib/install";
import { jobWorker } from "@/lib/jobWorker";

const PATIENCE = 3;

const encoder = jobWorker<{ picture: ImageBitmap; quality: number }, ArrayBuffer>(() => {
  if (isIOS() || !("convertToBlob" in OffscreenCanvas.prototype)) throw new Error("not needed, or no off-screen canvas");
  return new Worker(new URL("./frameWorker.js", import.meta.url), { type: "module" });
}, PATIENCE);

/** Gets ready, ahead of the first shot. */
export const warmUpFrames = encoder.warmUp;

export async function frameToJpeg(frame: HTMLCanvasElement, quality: number): Promise<ArrayBuffer> {
  if (encoder.warmUp()) {
    try {
      const picture = await createImageBitmap(frame);
      return await encoder.run({ picture, quality }, [picture]);
    } catch (err) {
      console.warn("Keeping the shot on the page instead.", err);
    }
  }
  const jpeg = await new Promise<Blob | null>((resolve) => { frame.toBlob(resolve, "image/jpeg", quality); });
  if (!jpeg) throw new Error("The camera's picture couldn't be kept.");
  return jpeg.arrayBuffer();
}
