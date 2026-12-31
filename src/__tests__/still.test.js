import { afterEach, describe, expect, it, vi } from "vitest";
import { askCamera, canFlash, fitStill, lineUp, photoAbilities, sizeIn, takeStill } from "@/lib/camera/still";

// A made-up room with plenty of different shapes in it, any size, seen from the middle.
const scene = (w, h, zoom = 1) => {
  const grey = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = ((x + 0.5) / w - 0.5) * (w / Math.max(w, h)) * zoom;
    const v = ((y + 0.5) / h - 0.5) * (h / Math.max(w, h)) * zoom;
    let s = 90 + 30 * Math.sin(u * 17 + 1) + 24 * Math.sin(v * 23 + u * 9);
    if (Math.hypot(u + 0.08, v + 0.1) < 0.09) s = 190; // a face
    if (Math.hypot(u - 0.16, v - 0.12) < 0.06) s = 30;
    if (u > 0.2 && v < -0.2) s = 220; // a window
    if (Math.abs(u + 0.25) < 0.03) s = 40; // a door frame
    grey[y * w + x] = s;
  }
  return { grey, w, h };
};
// The same picture lying down, so it needs turning `turn` degrees clockwise to stand up.
const lay = (p, turn) => {
  if (!turn) return p;
  const w = turn === 180 ? p.w : p.h;
  const h = turn === 180 ? p.h : p.w;
  const grey = new Float32Array(w * h);
  for (let v = 0; v < p.h; v++) for (let u = 0; u < p.w; u++) {
    const [x, y] = turn === 90 ? [v, h - 1 - u] : turn === 180 ? [w - 1 - u, h - 1 - v] : [w - 1 - v, u];
    grey[y * w + x] = p.grey[v * p.w + u];
  }
  return { grey, w, h };
};
// Lit from the camera: the middle far brighter, the edges gone dark.
const flashed = (p) => ({ ...p, grey: p.grey.map((g, i) => { const x = (i % p.w) / p.w - 0.5; const y = Math.floor(i / p.w) / p.h - 0.5; return Math.min(255, g * (0.25 + 1.6 * Math.exp(-(x * x + y * y) / 0.08))); }) });
const dim = (p) => ({ ...p, grey: p.grey.map((g) => g * 0.4) });

describe("lining a flash photo up with the viewfinder", () => {
  const seen = dim(scene(42, 56, 0.75)); // three quarters of what the camera sees

  it("stands it up whichever way it arrives", () => {
    for (const turn of [0, 90, 180, 270]) {
      const got = lineUp(lay(flashed(scene(120, 160)), turn), seen, 0.75);
      expect(got.sure).toBe(true);
      expect(got.turn).toBe(turn);
      expect(got.share).toBeCloseTo(0.75, 1);
    }
  });

  it("finds the same view in a photo that sees wider than the video", () => {
    const got = lineUp(lay(flashed(scene(120, 160)), 90), seen, 0.9); // told 0.9, really 0.75
    expect(got.turn).toBe(90);
    expect(Math.abs(got.share - 0.75)).toBeLessThan(0.05);
  });

  it("spots a selfie that comes back the other way round", () => {
    const mirror = (p) => ({ ...p, grey: p.grey.map((_, i) => p.grey[i - (i % p.w) + (p.w - 1 - (i % p.w))]) });
    const photo = scene(120, 160);
    expect(lineUp(mirror(photo), seen, 0.75, 0, true)).toMatchObject({ turn: 0, flipped: true, sure: true });
    expect(lineUp(lay(photo, 90), seen, 0.75, 0, true)).toMatchObject({ turn: 90, flipped: false, sure: true });
  });

  it("makes a sensible guess in the dark", () => {
    const dark = (w, h) => ({ grey: new Float32Array(w * h), w, h });
    expect(lineUp(dark(120, 160), dark(42, 56), 0.75)).toMatchObject({ turn: 0, sure: false });
    expect(lineUp(dark(160, 120), dark(42, 56), 0.75)).toMatchObject({ turn: 90, sure: false });
    expect(lineUp(dark(120, 160), dark(56, 42), 0.75, 90)).toMatchObject({ turn: 270, sure: false });
    // Never more than the photo has.
    const { share } = lineUp(dark(160, 90), dark(42, 56), 1);
    expect((share * 160 * 42) / 56).toBeLessThanOrEqual(90 * 1.02);
  });
});

describe("the phone's camera", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const track = (torch) => ({ readyState: "live", getCapabilities: () => ({ torch }) });
  const camera = (can) => ({ getPhotoCapabilities: async () => can });
  const android = { fillLightMode: ["auto", "off", "flash"], imageWidth: { min: 160, max: 9280, step: 1 }, imageHeight: { min: 120, max: 6944, step: 1 } };

  it("goes by what Android lists for a flash, and by the torch on iPhones", async () => {
    const flash = async (torch, can) => (await photoAbilities(track(torch), camera(can))).flash;
    expect(await flash(true, android)).toBe(true);
    expect(await flash(true, { fillLightMode: ["off"] })).toBe(false);
    expect(await flash(true, {})).toBe(true);
    expect(await flash(undefined, {})).toBe(false);
    expect((await photoAbilities(track(true), { getPhotoCapabilities: async () => { throw new Error("no"); } })).flash).toBe(true);
  });

  it("asks Android for a 12-megapixel photo, and for no light it hasn't listed", async () => {
    const { settings } = await photoAbilities(track(true), camera(android));
    expect(settings(true)).toEqual({ imageWidth: 4032, imageHeight: 3024, fillLightMode: "flash" });
    expect(settings(false)).toEqual({ imageWidth: 4032, imageHeight: 3024, fillLightMode: "off" });
    expect((await photoAbilities(track(false), camera({ imageWidth: { max: 3200 }, imageHeight: { max: 2400 } }))).settings(false)).toEqual({ imageWidth: 3200, imageHeight: 2400 });
    expect(sizeIn({ min: 100, max: 4000, step: 50 }, 3024)).toBe(3000);
    expect(sizeIn(undefined, 3024)).toBeUndefined();
  });

  it("leaves the size to an iPhone, which turns down any but its own", async () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)", maxTouchPoints: 5 });
    const { settings } = await photoAbilities(track(true), camera({ imageWidth: { max: 4032 }, imageHeight: { max: 3024 } }));
    expect(settings(true)).toEqual({ fillLightMode: "flash" });
    expect(settings(false)).toEqual({});
  });

  it("gives nothing back where a browser can't, and doesn't keep asking", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await takeStill(track(true))).toBeNull(); // no ImageCapture here
    expect(await takeStill(null)).toBeNull();
    expect(await canFlash(null)).toBe(false);
    const takePhoto = vi.fn(async () => { throw new Error("no"); });
    vi.stubGlobal("ImageCapture", class { getPhotoCapabilities = async () => ({}); takePhoto = takePhoto; });
    const phone = track(true);
    expect(await canFlash(phone)).toBe(true);
    expect(await takeStill(phone, { flash: true })).toBeNull();
    expect(takePhoto).toHaveBeenCalledWith({ fillLightMode: "flash" });
    // Having failed once, the next shot doesn't wait to find out again, with the flash or without.
    expect(await canFlash(phone)).toBe(false);
    expect(await takeStill(phone)).toBeNull();
    expect(takePhoto).toHaveBeenCalledTimes(1);
    // The front camera has no flash, so it's only asked for a photo.
    const front = track(false);
    expect(await takeStill(front, { flash: true })).toBeNull();
    expect(takePhoto).toHaveBeenCalledTimes(1);
    expect(await askCamera(front)).toMatchObject({ flash: false });
  });

  it("falls back to the viewfinder for a photo that can't be read", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("createImageBitmap", async () => { throw new Error("not a picture"); });
    expect(await fitStill(new Blob([]), { width: 30, height: 40 }, 1)).toBeNull();
  });
});
