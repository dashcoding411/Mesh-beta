// Who's in a roll photo, which its flash has to know to light them
// (look/people.js). It's worked out on the phone, in a worker so the page stays
// smooth, or on the page where a worker can't have the graphics chip, as in
// Safari and every browser on an iPhone.
import { isIOS } from "@/lib/install";
import { jobWorker } from "@/lib/jobWorker";
import { backgroundTurn } from "./flashSync";
import { openFinder, whoIsIn } from "./peopleFinder";

/** People as the finder saw them, a square of the photo at a time. */
export interface Who {
  width: number;
  height: number;
  looks: { box: { x: number; y: number; side: number }; head: boolean; mask: Uint8Array }[];
}

const safari = () => isIOS() || /^((?!chrome|android).)*safari/i.test(navigator.userAgent);

// The first photo waits for it to download.
const PATIENCE = 90;

const finder = jobWorker<{ frame?: ArrayBuffer; mirrored?: boolean }, Who | null>(() => {
  if (safari() || !("convertToBlob" in OffscreenCanvas.prototype)) throw new Error("no graphics chip for a worker");
  return new Worker(new URL("./finderWorker.js", import.meta.url), { type: "module" });
}, PATIENCE);

// On the page, it lets everything else have a go between looks.
const pause = () => new Promise((resolve) => { setTimeout(resolve, 30); }).then(backgroundTurn);

/** Gets it ready, ahead of the first photo. */
export function warmUpFinder(): void {
  (finder.warmUp() ? finder.run({}) : openFinder(pause)).catch(() => {});
}

/** Who's in a JPEG of what the camera saw, or null for nobody. Fails if that can't be worked out. */
export async function findWho(frame: ArrayBuffer, mirrored: boolean): Promise<Who | null> {
  if (finder.warmUp()) {
    try {
      return await finder.run({ frame, mirrored });
    } catch (err) {
      console.warn("Finding people on the page instead.", err);
    }
  }
  return whoIsIn(frame, { mirrored, pause });
}
