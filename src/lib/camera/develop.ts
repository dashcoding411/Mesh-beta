// Develops roll photos (digicam.js) in a worker, so the camera and the page
// stay smooth while it happens. On a phone that can't (iPhones before iOS
// 16.4), or if the worker comes to grief, it's done on the page instead.
import { jobWorker } from "@/lib/jobWorker";
import { developJpeg } from "./digicam";
import { backgroundTurn } from "./flashSync";

/** How a photo is developed (see developFrame in digicam.js). */
export interface Look {
  flash: boolean;
  mirrored: boolean;
  mono: boolean;
  date: Date;
}

export interface Made {
  photo: ArrayBuffer;
  thumb: ArrayBuffer;
  width: number;
  height: number;
}

// Most photos take it a second or two.
const PATIENCE = 30;

const developer = jobWorker<{ frame: ArrayBuffer; look: Look }, Made>(() => {
  if (!("convertToBlob" in OffscreenCanvas.prototype)) throw new Error("no off-screen canvas");
  return new Worker(new URL("./developWorker.js", import.meta.url), { type: "module" });
}, PATIENCE);

/** Gets the worker ready, ahead of the first photo. */
export const warmUpDeveloper = developer.warmUp;

/** Develops a JPEG of what the camera saw. One at a time. */
export async function develop(frame: ArrayBuffer, look: Look): Promise<Made> {
  if (developer.warmUp()) {
    try {
      return await developer.run({ frame, look });
    } catch (err) {
      console.warn("Developing on the page instead.", err);
    }
  }
  await backgroundTurn();
  return developJpeg(frame, look);
}
