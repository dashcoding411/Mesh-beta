// Developing a roll photo: who does it, and what happens when the flash can't
// be told who's in the photo. (The look itself is in rollsLook.test.js.)
import { beforeEach, describe, expect, it, vi } from "vitest";

const { findWho, developJpeg, inWorker } = vi.hoisted(() => ({ findWho: vi.fn(), developJpeg: vi.fn(), inWorker: { there: true, run: vi.fn() } }));
vi.mock("@/lib/camera/finder", () => ({ findWho, warmUpFinder: vi.fn() }));
vi.mock("@/lib/camera/peopleFinder", () => ({ NoFinder: class NoFinder extends Error {} }));
vi.mock("@/lib/camera/digicam", async (original) => ({ ...(await original()), developJpeg }));
vi.mock("@/lib/jobWorker", () => ({ jobWorker: () => ({ warmUp: () => inWorker.there, run: (job) => inWorker.run(job) }) }));

const { develop } = await import("@/lib/camera/develop");
const { toMono } = await import("@/lib/camera/digicam");
const { NoFinder } = await import("@/lib/camera/peopleFinder");

const frame = new ArrayBuffer(8);
const look = { flash: true, mirrored: false, mono: false, date: new Date(2026, 11, 31) };
const who = { width: 4, height: 3, looks: [] };

describe("developing a photo", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    inWorker.there = true;
    inWorker.run.mockReset().mockResolvedValue("from the worker");
    developJpeg.mockReset().mockResolvedValue("from the page");
    findWho.mockReset().mockResolvedValue(who);
  });

  it("tells the flash who's in it", async () => {
    expect(await develop(frame, { ...look, mirrored: true })).toBe("from the worker");
    expect(findWho).toHaveBeenCalledWith(frame, true);
    expect(inWorker.run).toHaveBeenCalledWith({ frame, look: { ...look, mirrored: true }, who });
  });

  it("doesn't look for anybody with the flash off", async () => {
    await develop(frame, { ...look, flash: false });
    expect(findWho).not.toHaveBeenCalled();
    expect(inWorker.run).toHaveBeenCalledWith({ frame, look: { ...look, flash: false }, who: null });
  });

  it("does it on the page if the worker can't", async () => {
    inWorker.run.mockRejectedValue(new Error("The worker stopped."));
    expect(await develop(frame, look)).toBe("from the page");
    inWorker.there = false;
    expect(await develop(frame, look)).toBe("from the page");
    expect(developJpeg).toHaveBeenLastCalledWith(frame, look, who);
  });

  it("waits, rather than spoil a photo, if it can't tell who's in it yet", async () => {
    findWho.mockRejectedValue(new Error("Failed to fetch"));
    await expect(develop(frame, look)).rejects.toThrow("Failed to fetch");
    expect(inWorker.run).not.toHaveBeenCalled();
  });

  it("leaves the light as it was once it's waited long enough, or on a phone that never can", async () => {
    const plain = { frame, look: { ...look, flash: false }, who: null };
    findWho.mockRejectedValue(new Error("Failed to fetch"));
    await develop(frame, look, { makeDo: true });
    expect(inWorker.run).toHaveBeenLastCalledWith(plain);
    inWorker.run.mockClear();
    findWho.mockRejectedValue(new NoFinder());
    await develop(frame, look);
    expect(inWorker.run).toHaveBeenLastCalledWith(plain);
  });
});

describe("black-and-white film", () => {
  const film = (...colours) => toMono(new Uint8ClampedArray(colours.flatMap((c) => [...c, 255])));

  it("leaves no colour, and keeps light things lighter than dark ones", () => {
    const px = film([230, 210, 190], [40, 120, 200], [20, 20, 25]);
    for (let i = 0; i < px.length; i += 4) expect([px[i + 1], px[i + 2]]).toEqual([px[i], px[i]]);
    expect(px[0]).toBeGreaterThan(px[4]);
    expect(px[4]).toBeGreaterThan(px[8]);
  });

  it("darkens a blue sky more than skin, like a yellow filter", () => {
    const [sky, , , , skin] = film([90, 150, 230], [220, 170, 140]);
    expect(skin).toBeGreaterThan(sky);
  });
});
