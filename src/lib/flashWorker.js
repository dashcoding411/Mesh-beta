// Develops Rolls photos off the main thread, so the camera never freezes
// while one is on. lib/digicam.js sends it a photo's pixels and what
// lib/people.js saw, and gets the pixels back.

import { develop } from "./flash";

self.onmessage = ({ data: { id, buffer, width, height, flash, who } }) => {
  try {
    develop(new Uint8ClampedArray(buffer), width, height, who, { flash });
    self.postMessage({ id, buffer }, [buffer]);
  } catch (err) {
    self.postMessage({ id, error: err?.message || "Couldn't develop the photo" });
  }
};
