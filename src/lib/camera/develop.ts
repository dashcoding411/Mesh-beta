// Develops roll photos (digicam.js) in a worker, so the camera and the page
// stay smooth while it happens. On a phone that can't (iPhones before iOS
// 16.4), or if the worker comes to grief, it's done on the page instead.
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

type Answer = { made?: Made; problem?: string };

// Seconds the worker has for one photo. Most take one or two.
const PATIENCE = 30;

let worker: Worker | null = null;
let noWorker = false;

/** Gets the worker ready, ahead of the first photo. */
export function warmUpDeveloper(): Worker | null {
  if (worker || noWorker) return worker;
  try {
    if (!("convertToBlob" in OffscreenCanvas.prototype)) throw new Error("no off-screen canvas");
    worker = new Worker(new URL("./developWorker.js", import.meta.url), { type: "module" });
    // Its script couldn't be fetched, most likely.
    worker.onerror = giveUpOnWorker;
  } catch {
    noWorker = true;
  }
  return worker;
}

function giveUpOnWorker() {
  worker?.terminate();
  worker = null;
  noWorker = true;
}

function inWorker(w: Worker, frame: ArrayBuffer, look: Look): Promise<Made> {
  return new Promise((resolve, reject) => {
    let left = PATIENCE;
    const done = () => {
      clearInterval(timer);
      w.onmessage = null;
      w.onerror = giveUpOnWorker;
    };
    const fail = (why: string) => { done(); reject(new Error(why)); };
    // Counted, so time the phone spent locked (when nothing runs) doesn't count.
    const timer = setInterval(() => { left -= 1; if (left <= 0) fail("The worker took too long."); }, 1000);
    w.onmessage = ({ data }: MessageEvent<Answer>) => {
      if (!data.made) return fail(data.problem || "The worker couldn't develop it.");
      done();
      resolve(data.made);
    };
    w.onerror = () => fail("The worker stopped.");
    w.postMessage({ frame, look });
  });
}

/** Develops a JPEG of what the camera saw. One at a time. */
export async function develop(frame: ArrayBuffer, look: Look): Promise<Made> {
  const w = warmUpDeveloper();
  if (w) {
    try {
      return await inWorker(w, frame, look);
    } catch (err) {
      console.warn("Developing on the page instead.", err);
      giveUpOnWorker();
    }
  }
  await backgroundTurn();
  return developJpeg(frame, look);
}
