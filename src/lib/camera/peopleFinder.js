// The finder of people (look/people.js), downloaded and running on this
// device's graphics chip. For a worker or the page (see finder.ts).
import partsBin from "@/assets/people/parts.bin?url";
import partsJson from "@/assets/people/parts.json?url";
import { within } from "@/lib/within";
import { drawPart } from "./frame";
import { findPeople, loadFinder, looker } from "./look/people";

/** This device can't run it, so there's no use asking again. */
export class NoFinder extends Error {
  constructor() {
    super("The people finder can't run on this device.");
    this.name = "NoFinder";
  }
}

const CHIP = "webgl"; // without the graphics chip a photo would take minutes
const LONGEST = 45_000; // for one photo, which usually takes a second or two

async function toChip(tf) {
  if (tf.getBackend() !== CHIP && !(await tf.setBackend(CHIP).catch(() => false))) throw new NoFinder();
}

let once = null;
/** Gets it ready, which the first time means downloading it. */
export function openFinder(pause) {
  once ||= (async () => {
    const tf = await import("@tensorflow/tfjs");
    tf.enableProdMode();
    await toChip(tf);
    return loadFinder(tf, { json: partsJson, bin: partsBin }, pause);
  })();
  once.catch(() => { once = null; });
  return once;
}

// A phone can take the graphics chip away from a page that's been left and
// come back to. It then never answers, or answers with nothing, until it's
// started again.
async function startAgain({ tf }) {
  once = null;
  const make = tf.findBackendFactory(CHIP);
  tf.removeBackend(CHIP);
  tf.registerBackend(CHIP, make, 2);
}

/**
 * Who's in a frame (JPEG bytes), for `develop` in look/flash.js: null if there's
 * nobody. `mirrored` as it is for developFrame (digicam.js), so they agree on
 * which side is which. `pause` is waited for between looks. Throws if it can't
 * tell, as with no signal the first time.
 */
export async function whoIsIn(frame, { mirrored = false, pause = async () => {} } = {}) {
  let finder = await openFinder(pause);
  const picture = await createImageBitmap(new Blob([frame], { type: "image/jpeg" }));
  const { width, height } = picture;
  const photo = drawPart(picture, { x: 0, y: 0, w: width, h: height }, Math.max(width, height), mirrored);
  picture.close();
  const look = async () => {
    const see = looker(finder, photo);
    return findPeople(async (box) => { await pause(); await toChip(finder.tf); return see(box); }, width, height);
  };
  try {
    try {
      return await within(LONGEST, look());
    } catch (err) {
      if (err instanceof NoFinder) throw err;
      await startAgain(finder);
      finder = await openFinder(pause);
      return await within(LONGEST, look());
    }
  } finally {
    photo.width = photo.height = 0;
  }
}
