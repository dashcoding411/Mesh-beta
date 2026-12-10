// Develops roll photos in a worker (see develop.ts).
import { developJpeg } from "./digicam";

self.onmessage = async ({ data: { frame, look } }) => {
  try {
    const made = await developJpeg(frame, look);
    self.postMessage({ made }, [made.photo, made.thumb]);
  } catch (err) {
    self.postMessage({ problem: String(err?.message || err) });
  }
};
