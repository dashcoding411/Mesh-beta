// Timing a roll shot to its flash (features/rolls/RollCamera.jsx). A phone
// can't fire its light in step with the picture the way a camera's flash
// does: the torch takes a moment to come on, the picture arrives a few
// frames late, and the camera's exposure then settles on the new light. So
// the shot waits until the light shows in the picture and has settled,
// rather than for a fixed time (which sometimes caught the frame before the
// light, and came out black). Kept free of the camera, so it can be tested.

// While a shot is being timed, heavy background work (developing and checking
// earlier shots) waits its turn, so the phone isn't too busy to watch the
// light come on: that work runs on the same thread as the camera's timing.
let hold: Promise<void> | null = null;
let release = () => {};
/** Holds background work back until the returned function is called. */
export function holdBackground(): () => void {
  if (!hold) hold = new Promise<void>((resolve) => { release = () => { hold = null; resolve(); }; });
  return () => release();
}
/** Resolves once no shot is being taken (straight away, usually). */
export const backgroundTurn = (): Promise<void> => hold || Promise.resolve();

/** How a wait reads the camera: `read()` is the picture's brightness (0 to 255), `next()` resolves at the next frame. */
export interface FrameSource {
  read: () => number;
  next: () => Promise<unknown>;
  now?: () => number;
  maxMs?: number;
}

/**
 * Waits for a flash to show in the picture: for its brightness (0 to 255,
 * from `read()`) to rise above `before`, then hold steady for two frames.
 * In a bright place, where a flash barely shows, it only waits a moment.
 * `next()` resolves at the next frame. Resolves to { lit, brightness }:
 * whether the light was seen, and the brightness then, at the latest once
 * `maxMs` has passed.
 */
export async function waitForLight({ before, read, next, now = () => performance.now(), maxMs = 1000, minMs = 80 }: FrameSource & { before: number; minMs?: number }): Promise<{ lit: boolean; brightness: number }> {
  const start = now();
  const rise = Math.max(6, before * 0.12);
  const bright = before > 150;
  let prev = before;
  let brightness = before;
  let lit = false;
  let steady = 0;
  // A moment the phone was too busy to look doesn't count against the wait
  // (up to three times as long in all): the light may have come on then.
  let budget = maxMs;
  let last = start;
  while (now() - start < Math.min(budget, maxMs * 3)) {
    await next();
    const t = now();
    if (t - last > 200) budget += t - last - 33;
    last = t;
    brightness = read();
    if (!lit && brightness >= before + rise) lit = true;
    steady = Math.abs(brightness - prev) <= Math.max(3, prev * 0.05) ? steady + 1 : 0;
    prev = brightness;
    const waited = now() - start;
    if (waited < minMs) continue;
    if (lit && steady >= 2) break;
    if (bright && waited >= 250 && steady >= 1) break;
  }
  return { lit, brightness };
}

/** Under this (0 to 255), a picture is black: nothing to take. */
export const BLACK = 4;

/**
 * Waits (up to `maxMs`) for the picture not to be black, as when the camera
 * is only just sending frames again. Resolves to the brightness it got to.
 */
export async function waitForPicture({ read, next, now = () => performance.now(), maxMs = 500 }: FrameSource): Promise<number> {
  const start = now();
  let brightness = read();
  while (brightness < BLACK && now() - start < maxMs) {
    await next();
    brightness = read();
  }
  return brightness;
}
