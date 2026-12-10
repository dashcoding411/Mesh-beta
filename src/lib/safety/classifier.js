// The picture classifier behind the image check (imageCheck.js): NSFWJS's
// MobileNetV2, on this device. For use on the page or in a worker.
import { within } from "@/lib/within";

/**
 * The classifier looks at 224 px, so a big photo is shrunk to this first:
 * quicker, and it keeps a 12-megapixel picture out of the graphics chip's
 * memory.
 */
export const LOOK_SIDE = 448;

/** Downloads it. `backend` is what to run it on: "webgl" (the graphics chip), "cpu", or "" for the best there is. */
export async function openClassifier(backend = "") {
  const [tf, { load }, { MobileNetV2MidModel }] = await Promise.all([
    import("@tensorflow/tfjs"),
    import("nsfwjs/core"),
    import("nsfwjs/models/mobilenet_v2_mid"),
  ]);
  tf.enableProdMode();
  if (backend && !(await tf.setBackend(backend))) throw new Error(`The image check can't run on ${backend} here.`);
  return load("MobileNetV2Mid", { modelDefinitions: [MobileNetV2MidModel] });
}

/** Whether these are a real answer: probabilities, which add up to one. */
export function isAnswer(predictions) {
  const sum = (predictions || []).reduce((n, { probability }) => n + probability, 0);
  return Math.abs(sum - 1) < 0.05;
}

const ANSWER_TIME = 20_000;

/** Its class probabilities for a picture. Throws if it doesn't give a real answer. */
export async function ask(classifier, picture) {
  const predictions = await within(ANSWER_TIME, classifier.classify(picture));
  if (!isAnswer(predictions)) throw new Error("The image check gave no answer.");
  return predictions;
}
