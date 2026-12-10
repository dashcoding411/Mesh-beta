// What's on a canvas, as a picture file.
//
// Chrome does this for a page only once it thinks the page is idle, which
// with a camera or an animation running takes it up to a second: a long time
// to wait for TAKEN. In a worker it doesn't wait. (Safari never does, so
// iPhones have no need of one.)
import { isIOS } from "@/lib/install";
import { jobWorker } from "@/lib/jobWorker";

interface Job {
  picture: ImageBitmap;
  type: string;
  quality?: number;
}

const PATIENCE = 4;

const encoder = jobWorker<Job, Blob>(() => {
  if (isIOS() || !("convertToBlob" in OffscreenCanvas.prototype)) throw new Error("not needed, or no off-screen canvas");
  return new Worker(new URL("./encodeWorker.js", import.meta.url), { type: "module" });
}, PATIENCE);

/** Gets ready, ahead of the first picture. */
export const warmUpEncoder = encoder.warmUp;

/** Like canvas.toBlob: a browser that can't make `type` makes a PNG. */
export async function encode(canvas: HTMLCanvasElement, type: "image/jpeg" | "image/webp" | "image/png", quality?: number): Promise<Blob> {
  if (encoder.warmUp()) {
    try {
      const picture = await createImageBitmap(canvas);
      return await encoder.run({ picture, type, quality }, [picture]);
    } catch (err) {
      console.warn("Making the picture on the page instead.", err);
    }
  }
  const blob = await new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, type, quality); });
  if (!blob) throw new Error("That picture couldn't be made.");
  return blob;
}
