import { describe, expect, it } from "vitest";
import { backgroundTurn, BLACK, holdBackground, waitForLight, waitForPicture } from "@/lib/camera/flashSync";

// A camera that sends `frames` (brightness per frame) 33 ms apart.
function camera(frames) {
  let t = 0;
  let i = -1;
  return {
    next: async () => { t += 33; i = Math.min(i + 1, frames.length - 1); },
    read: () => frames[Math.max(0, i)],
    now: () => t,
    elapsed: () => t,
  };
}

describe("timing a shot to its flash", () => {
  it("waits for the light to show, then for the exposure to settle on it", async () => {
    // Dark room: two frames before the torch shows, a jump, then exposure settles.
    const cam = camera([20, 21, 20, 140, 120, 110, 108, 107, 107, 107, 107]);
    const { lit, brightness } = await waitForLight({ before: 20, ...cam });
    expect(lit).toBe(true);
    expect(brightness).toBeGreaterThan(100);
    expect(brightness).toBeLessThan(112); // not the overexposed first frame
    expect(cam.elapsed()).toBeLessThan(400);
  });

  it("doesn't wait long in a bright place, where a flash barely shows", async () => {
    const cam = camera([200, 202, 203, 203, 203, 203, 203, 203, 203, 203, 203, 203]);
    await waitForLight({ before: 200, ...cam });
    expect(cam.elapsed()).toBeLessThan(330);
  });

  it("gives up waiting after the longest wait, and says the light never showed", async () => {
    const cam = camera(new Array(60).fill(18));
    const { lit } = await waitForLight({ before: 18, maxMs: 1000, ...cam });
    expect(lit).toBe(false);
    expect(cam.elapsed()).toBeGreaterThanOrEqual(1000);
    expect(cam.elapsed()).toBeLessThan(1100);
  });

  it("keeps watching after the phone was too busy to look for a moment", async () => {
    // The torch is asked for, then the phone is busy for 900 ms (another shot
    // developing), and the light came on meanwhile.
    let t = 0;
    let i = -1;
    const frames = [20, 20, 150, 150, 150, 150];
    const cam = {
      next: async () => { i += 1; t += i === 2 ? 900 : 33; },
      read: () => frames[Math.min(i, frames.length - 1)],
      now: () => t,
    };
    const { lit, brightness } = await waitForLight({ before: 20, maxMs: 1000, ...cam });
    expect(lit).toBe(true);
    expect(brightness).toBe(150);
  });

  it("doesn't count black frames from the camera restarting as the flash", async () => {
    const cam = camera([0, 0, 0, 0, 90, 92, 92, 92, 92, 92]);
    const { lit, brightness } = await waitForLight({ before: 30, ...cam });
    expect(lit).toBe(true);
    expect(brightness).toBe(92);
  });

  it("waits a moment for a black picture to come back, and no longer", async () => {
    const back = camera([0, 1, 2, 60, 60]);
    expect(await waitForPicture({ ...back, read: () => (back.elapsed() === 0 ? 0 : back.read()) })).toBe(60);
    const gone = camera(new Array(40).fill(0));
    expect(await waitForPicture({ ...gone, maxMs: 500 })).toBeLessThan(BLACK);
    expect(gone.elapsed()).toBeLessThan(560);
  });
});

describe("holding background work during a shot", () => {
  it("lets it carry on only once the shot is done", async () => {
    let ran = false;
    const later = () => new Promise((r) => setTimeout(() => r("held"), 10));
    expect(await Promise.race([backgroundTurn().then(() => "free"), later()])).toBe("free");
    const done = holdBackground();
    backgroundTurn().then(() => { ran = true; });
    await new Promise((r) => setTimeout(r, 10));
    expect(ran).toBe(false);
    done();
    await new Promise((r) => setTimeout(r, 0));
    expect(ran).toBe(true);
  });
});
