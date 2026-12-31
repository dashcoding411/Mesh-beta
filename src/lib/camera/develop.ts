// Develops roll photos (digicam.js) in a worker, so the camera and the page
// stay smooth while it happens. On a phone that can't (iPhones before iOS
// 16.4), or if the worker comes to grief, it's done on the page instead.
import { jobWorker } from "@/lib/jobWorker";
import { developJpeg } from "./digicam";
import { findWho, warmUpFinder, type Who } from "./finder";
import { backgroundTurn } from "./flashSync";
import { NoFinder } from "./peopleFinder";

/** Whether to light a photo as a flash would, or leave the light as it was. "real" is when the phone's own flash lit it. */
export type Flash = boolean | "real";

/** How a photo is developed (see developFrame in digicam.js). */
export interface Look {
  flash: Flash;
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

// Most photos take it a few seconds, and an old phone a good deal longer.
const PATIENCE = 90;

const developer = jobWorker<{ frame: ArrayBuffer; look: Look; who: Who | null }, Made>(() => {
  if (!("convertToBlob" in OffscreenCanvas.prototype)) throw new Error("no off-screen canvas");
  return new Worker(new URL("./developWorker.js", import.meta.url), { type: "module" });
}, PATIENCE);

/** Gets ready, ahead of the first photo. */
export function warmUpDeveloper(): void {
  developer.warmUp();
  warmUpFinder();
}

/**
 * Develops a JPEG of what the camera saw. A flash has to know who's in it, so
 * this fails if that can't be worked out, as with no signal the first time,
 * unless it's to `makeDo`: then the light stays as it was.
 */
export async function develop(frame: ArrayBuffer, look: Look, { makeDo = false } = {}): Promise<Made> {
  let who: Who | null = null;
  if (look.flash) {
    try {
      who = await findWho(frame, look.mirrored);
    } catch (err) {
      if (!makeDo && !(err instanceof NoFinder)) throw err;
      console.warn("Developing without the flash's light.", err);
      look = { ...look, flash: false };
    }
  }
  if (developer.warmUp()) {
    try {
      return await developer.run({ frame, look, who });
    } catch (err) {
      console.warn("Developing on the page instead.", err);
    }
  }
  await backgroundTurn();
  return developJpeg(frame, look, who);
}
