import { describe, expect, it } from "vitest";
import { applyTables, evenOut, frameStats, gradePixels, quietColour, rng, sharpen, toMono } from "@/lib/camera/digicam.js";

// A test frame: `fill(x, y)` gives [r, g, b] for each pixel.
function frame(w, h, fill) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b] = fill(x, y);
    const i = (y * w + x) * 4;
    px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255;
  }
  return px;
}
const lum = (px, i) => 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
const meanOf = (px) => {
  const m = [0, 0, 0];
  for (let i = 0; i < px.length; i += 4) { m[0] += px[i]; m[1] += px[i + 1]; m[2] += px[i + 2]; }
  return m.map((v) => v / (px.length / 4));
};
// A scene with a full range of tones, times a light's colour.
const scene = (w, h, light = [1, 1, 1], level = 1) => frame(w, h, (x, y) => {
  const v = (((x * 7 + y * 13) % 97) / 96) * 250 * level + 3;
  return light.map((k) => Math.min(255, v * k));
});

describe("evening a frame out before the look", () => {
  it("measures where a frame's tones sit, its cast and its noise", () => {
    const flat = frameStats(scene(120, 120), 120, 120, 2);
    expect(flat.black).toBeLessThan(15);
    expect(flat.white).toBeGreaterThan(235);
    expect(flat.median).toBeGreaterThan(100);
    expect(flat.median).toBeLessThan(155);
    const orange = frameStats(scene(120, 120, [1.25, 1, 0.6]), 120, 120, 2);
    expect(orange.cast[0]).toBeGreaterThan(orange.cast[2] + 30);
    // Noise: a smooth grey is quiet; the same grey with speckle isn't.
    const rand = rng(4);
    const quiet = frameStats(frame(80, 80, () => [120, 120, 120]), 80, 80, 1);
    const noisy = frameStats(frame(80, 80, () => { const v = 120 + (rand() - 0.5) * 30; return [v, v, v]; }), 80, 80, 1);
    expect(quiet.noise).toBeLessThan(1);
    expect(noisy.noise).toBeGreaterThan(4);
  });

  it("leaves a well-exposed photo exactly as it was", () => {
    const px = scene(120, 120);
    const { luts, gamma, gain } = evenOut(frameStats(px, 120, 120, 2));
    expect(gamma).toBe(1);
    expect(gain).toBe(1);
    for (const lut of luts) for (let v = 0; v < 256; v += 5) expect(Math.abs(lut[v] - v)).toBeLessThanOrEqual(1);
  });

  it("keeps a mild cast, like a warm shop window, as it is", () => {
    const px = scene(120, 120, [1.08, 1, 0.9]);
    const { wb } = evenOut(frameStats(px, 120, 120, 2), { flash: true });
    for (const k of wb) expect(Math.abs(k - 1)).toBeLessThan(0.02);
  });

  it("never darkens a photo", () => {
    const px = scene(120, 120, [1, 1, 1], 1.1);
    const { luts } = evenOut(frameStats(px, 120, 120, 2));
    for (const lut of luts) for (let v = 0; v < 256; v += 5) expect(lut[v]).toBeGreaterThanOrEqual(v - 1);
  });

  it("brightens a dim photo, within limits", () => {
    const px = scene(120, 120, [1, 1, 1], 0.35);
    const before = meanOf(px);
    const even = evenOut(frameStats(px, 120, 120, 2));
    const after = meanOf(applyTables(px.slice(), even.luts));
    expect(after[1]).toBeGreaterThan(before[1] * 1.8);
    expect(even.gain).toBeLessThanOrEqual(2.4);
    expect(even.gamma).toBeGreaterThanOrEqual(0.7);
  });

  it("keeps a flash photo's dark background dark", () => {
    // A lit subject in the middle, black all round: the flash look.
    const px = frame(120, 120, (x, y) => (Math.hypot(x - 60, y - 60) < 30 ? [210, 180, 160] : [4, 4, 5]));
    const flash = evenOut(frameStats(px, 120, 120, 2), { flash: true });
    expect(flash.gamma).toBe(1);
    expect(flash.luts[1][4]).toBeLessThan(8);
    const ambient = evenOut(frameStats(px, 120, 120, 2), { flash: false });
    expect(ambient.luts[1][40]).toBeGreaterThanOrEqual(flash.luts[1][40]);
  });

  it("pulls a lamp's strong orange back to a mild warmth", () => {
    const px = scene(120, 120, [1.3, 1, 0.6]);
    const before = meanOf(px);
    const after = meanOf(applyTables(px.slice(), evenOut(frameStats(px, 120, 120, 2)).luts));
    const warmth = (m) => m[0] - m[2];
    expect(warmth(after)).toBeLessThan(warmth(before) * 0.65);
    expect(warmth(after)).toBeGreaterThan(warmth(before) * 0.25);
  });

  it("corrects a field of grass far less than a lamp", () => {
    const grass = frame(60, 60, (x, y) => { const v = 0.6 + ((x + y) % 10) / 25; return [80 * v, 150 * v, 60 * v]; });
    const { wb } = evenOut(frameStats(grass, 60, 60, 1));
    expect(wb[1]).toBeGreaterThan(0.85); // green barely held back
  });
});

describe("cleaning a frame up", () => {
  it("takes out coloured speckle and keeps each pixel's brightness", () => {
    const w = 60;
    const h = 60;
    const rand = rng(11);
    const px = frame(w, h, () => [120 + (rand() - 0.5) * 60, 120 + (rand() - 0.5) * 60, 120 + (rand() - 0.5) * 60]);
    const small = frame(15, 15, () => [120, 120, 120]);
    const before = px.slice();
    quietColour(px, w, h, small, 15, 15, 0.85);
    const spread = (a) => { let s = 0; for (let i = 0; i < a.length; i += 4) s += Math.abs(a[i] - a[i + 2]); return s / (a.length / 4); };
    expect(spread(px)).toBeLessThan(spread(before) * 0.3);
    for (let i = 0; i < px.length; i += 4 * 97) expect(Math.abs(lum(px, i) - lum(before, i))).toBeLessThan(1.5);
  });

  it("sharpens an enlarged edge and leaves flat areas alone", () => {
    const w = 40;
    const h = 8;
    // A soft step from 80 to 160 across five pixels.
    const px = frame(w, h, (x) => { const t = Math.min(1, Math.max(0, (x - 18) / 5)); const v = 80 + 80 * t; return [v, v, v]; });
    const out = sharpen(px.slice(), w, h, 2, 0.8);
    const at = (a, x) => a[(4 * w + x) * 4];
    expect(at(out, 23) - at(out, 18)).toBeGreaterThan(at(px, 23) - at(px, 18)); // steeper
    expect(at(out, 3)).toBe(at(px, 3)); // the flat dark side unchanged
    expect(at(out, 36)).toBe(at(px, 36)); // and the flat light side
  });

  it("can skip the softening for frames that were enlarged", () => {
    const w = 20;
    const h = 4;
    const px = frame(w, h, (x) => (x < 10 ? [60, 60, 60] : [200, 200, 200]));
    const soft = px.slice();
    for (let i = 0; i < soft.length; i += 4) { const x = (i / 4) % w; if (x === 9 || x === 10) soft[i] = soft[i + 1] = soft[i + 2] = 130; }
    const softened = gradePixels(px.slice(), soft, w, h, { flash: false, seed: 5 });
    const kept = gradePixels(px.slice(), soft, w, h, { flash: false, seed: 5, soften: 0 });
    const at = (a, x) => a[(2 * w + x) * 4 + 1];
    expect(at(kept, 10) - at(kept, 9)).toBeGreaterThan(at(softened, 10) - at(softened, 9));
  });
});

describe("black-and-white film", () => {
  it("leaves no colour, and keeps light things lighter than dark ones", () => {
    const px = frame(3, 1, (x) => [[230, 210, 190], [40, 120, 200], [20, 20, 25]][x]);
    toMono(px);
    for (let i = 0; i < px.length; i += 4) expect(px[i]).toBe(px[i + 1]) && expect(px[i + 1]).toBe(px[i + 2]);
    expect(px[0]).toBeGreaterThan(px[4]);
    expect(px[4]).toBeGreaterThan(px[8]);
  });

  it("darkens a blue sky more than skin, like a yellow filter", () => {
    const sky = toMono(frame(1, 1, () => [90, 150, 230]))[0];
    const skin = toMono(frame(1, 1, () => [220, 170, 140]))[0];
    expect(skin).toBeGreaterThan(sky);
  });
});
