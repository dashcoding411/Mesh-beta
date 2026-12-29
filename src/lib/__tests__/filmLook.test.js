import { describe, expect, it } from "vitest";
import { blur, developPixels, filmColour, filmTable, lightMap, meter, skinLike } from "../filmLook.js";

const W = 96;
const H = 128;
// A picture painted by `at(x, y)`, each colour 0 to 255.
const paint = (at, w = W, h = H) => {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; [px[i], px[i + 1], px[i + 2]] = at(x, y); px[i + 3] = 255; }
  return px;
};
const develop = (at, options) => { const px = paint(at); developPixels(px, W, H, options); return px; };
// The average colour round a point.
const around = (px, x0, y0, r = 3) => {
  const sum = [0, 0, 0];
  let n = 0;
  for (let y = y0 - r; y <= y0 + r; y++) for (let x = x0 - r; x <= x0 + r; x++) { const i = (y * W + x) * 4; for (let k = 0; k < 3; k++) sum[k] += px[i + k]; n++; }
  return sum.map((v) => v / n);
};
const light = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const hue = ([r, g, b]) => (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI;
const colourfulness = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b);

// Real skin, from very dark to very pale, in ordinary light.
const SKIN = [[58, 38, 30], [94, 62, 48], [128, 86, 66], [172, 122, 98], [205, 158, 134], [232, 194, 174]];
const film = (c) => filmColour(...c.map((v) => v / 255)).map((v) => v * 255);

describe("the film's colour", () => {
  it("keeps greys rising from black to white, with rich shadows and held highlights", () => {
    let last = -1;
    for (let v = 0; v <= 255; v += 5) { const y = light(film([v, v, v])); expect(y).toBeGreaterThanOrEqual(last); last = y; }
    expect(light(film([0, 0, 0]))).toBeLessThan(3);
    expect(light(film([255, 255, 255]))).toBeGreaterThan(244);
    expect(light(film([70, 70, 70]))).toBeLessThan(62); // shadows deeper
    expect(light(film([215, 215, 215]))).toBeLessThan(255);
  });

  it("warms the highlights to cream without staining white or black", () => {
    const [r, , b] = film([205, 205, 205]);
    expect(r - b).toBeGreaterThan(8);
    expect(r - b).toBeLessThan(45);
    expect(colourfulness(film([0, 0, 0]))).toBeLessThan(4);
  });

  it("keeps every skin its own: never one colour, never lighter than its neighbour", () => {
    const after = SKIN.map(film);
    for (let i = 1; i < SKIN.length; i++) expect(light(after[i]) - light(after[i - 1])).toBeGreaterThan(12);
    after.forEach((c, i) => {
      expect(Math.abs(hue(c) - hue(SKIN[i]))).toBeLessThan(12); // still that person's colour
      expect(light(c) - light(SKIN[i])).toBeLessThan(16); // and not bleached
      expect(c[0]).toBeGreaterThan(c[1]);
      expect(c[1]).toBeGreaterThan(c[2]);
    });
  });

  it("darkens greens toward olive, and pales skies without going grey", () => {
    const leaf = film([70, 140, 60]);
    expect(light(leaf)).toBeLessThan(light([70, 140, 60]) - 8);
    expect(hue(leaf)).toBeLessThan(hue([70, 140, 60]) - 4);
    const sky = film([110, 160, 225]);
    expect(colourfulness(sky)).toBeLessThan(colourfulness([110, 160, 225]));
    expect(sky[2]).toBeGreaterThan(sky[0] + 15); // still a blue sky
  });

  it("knows skin of every shade from grass, sky and grey", () => {
    for (const c of SKIN.slice(1)) expect(skinLike(...film(c).map((v) => v / 255))).toBeGreaterThan(0.3);
    for (const c of [[70, 140, 60], [110, 160, 225], [128, 128, 128], [200, 20, 30]]) expect(skinLike(...film(c).map((v) => v / 255))).toBeLessThan(0.1);
  });

  it("looks colours up in a table that agrees with the sum", () => {
    const t = filmTable();
    expect(t).toHaveLength(33 ** 3 * 4);
    const at = (r, g, b) => Array.from(t.subarray(((r * 33 + g) * 33 + b) * 4, ((r * 33 + g) * 33 + b) * 4 + 3));
    for (const c of [[0, 0, 0], [16, 16, 16], [24, 16, 10], [32, 32, 32]]) at(...c).forEach((v, k) => expect(v).toBeCloseTo(filmColour(...c.map((n) => n / 32))[k], 5));
  });
});

describe("developing a roll photo", () => {
  // Someone in the middle of a room: a face, dark hair, a white shirt, a plain wall.
  const room = (skin, wall = [120, 116, 110]) => (x, y) => {
    const face = Math.hypot((x - 48) / 13, (y - 50) / 17) < 1;
    if (face) return skin;
    if (Math.hypot((x - 48) / 17, (y - 40) / 18) < 1 && y < 50) return [28, 24, 24];
    if (y > 72 && Math.abs(x - 48) < 26) return [225, 225, 228];
    return wall;
  };

  it("adds no grain: a smooth wall stays smooth", () => {
    const px = develop(() => [140, 132, 120]);
    // Along a row near the middle, neighbours differ by no more than rounding.
    for (let x = 30; x < 66; x++) { const i = (64 * W + x) * 4; for (let k = 0; k < 3; k++) expect(Math.abs(px[i + k] - px[i + 4 + k])).toBeLessThanOrEqual(2); }
  });

  it("develops the same photo the same way every time", () => {
    expect(develop(room([172, 122, 98]))).toEqual(develop(room([172, 122, 98])));
  });

  it("lights the person and lets the room fall away, without bleaching a face", () => {
    for (const skin of SKIN.slice(1)) {
      const before = light(skin);
      const px = develop(room(skin));
      const face = light(around(px, 48, 54));
      const wall = light(around(px, 6, 8));
      expect(wall).toBeLessThan(light([120, 116, 110]) - 18); // the room goes down
      expect(face).toBeGreaterThan(before - 6); // the face doesn't
      expect(face).toBeLessThan(before + 55);
      expect(Math.max(...around(px, 48, 54))).toBeLessThan(250); // nor does it burn out
    }
  });

  it("adds much less light when a real flash fired, and with the flash off", () => {
    const face = (options) => light(around(develop(room([94, 62, 48]), options), 48, 54));
    const wall = (options) => light(around(develop(room([94, 62, 48]), options), 6, 8));
    expect(face({ flash: true })).toBeGreaterThan(face({ flash: true, fired: true }) + 3);
    expect(face({ flash: true })).toBeGreaterThan(face({ flash: false }) + 3);
    expect(wall({ flash: false })).toBeGreaterThan(wall({ flash: true })); // and less fall-off
  });

  it("fills the dark side of a face more than the lit side, keeping its shape", () => {
    const half = (x, y) => (Math.hypot((x - 48) / 15, (y - 54) / 20) < 1 ? (x < 48 ? [196, 146, 120] : [78, 52, 42]) : [90, 88, 84]);
    const px = develop(half);
    const lit = [light([196, 146, 120]), light(around(px, 40, 54, 2))];
    const dark = [light([78, 52, 42]), light(around(px, 56, 54, 2))];
    expect(dark[1] / dark[0]).toBeGreaterThan(lit[1] / lit[0]);
    expect(lit[1]).toBeGreaterThan(dark[1] * 1.3); // still a face with a lit side, not a flat one
  });

  it("leaves no outline round a person", () => {
    // A dark shirt on a pale wall: the wall right beside it is no brighter or
    // darker than the wall a little further along.
    const px = develop((x, y) => (Math.abs(x - 48) < 14 && y > 40 ? [40, 40, 46] : [170, 165, 158]));
    const row = (x) => light(around(px, x, 80, 1));
    const steps = [];
    for (let x = 68; x < 88; x += 2) steps.push(row(x) - row(x + 2));
    expect(Math.max(...steps.map(Math.abs))).toBeLessThan(9);
  });

  it("copes with any size and shape, and with pure black, white and see-through", () => {
    for (const [w, h] of [[1, 1], [7, 5], [33, 64], [101, 40]]) {
      for (const v of [0, 255]) {
        const px = new Uint8ClampedArray(w * h * 4).fill(v);
        developPixels(px, w, h);
        for (let i = 0; i < px.length; i += 4) expect(px[i + 3]).toBe(255);
        expect(px[0]).toBeGreaterThanOrEqual(v ? 200 : 0);
        expect(px[0]).toBeLessThanOrEqual(v ? 255 : 6);
      }
    }
  });
});

describe("reading a photo's light", () => {
  const flat = (r, g, b, n = 64) => [r, g, b].map((v) => new Float32Array(n).fill(v));

  it("takes some of the colour out of the light, never all of it", () => {
    const { gains } = meter(...flat(0.35, 0.2, 0.08)); // an orange bar
    expect(gains[2] / gains[0]).toBeGreaterThan(1.05);
    expect((0.08 * gains[2]) / (0.35 * gains[0])).toBeLessThan(0.45); // still a warm room
    const grey = meter(...flat(0.16, 0.16, 0.16)).gains;
    expect(grey[0]).toBeCloseTo(grey[2], 5);
  });

  it("brings a bright photo down more readily than it pushes a dark one up", () => {
    const bright = meter(...flat(0.7, 0.7, 0.7)).gains[1];
    const dark = meter(...flat(0.02, 0.02, 0.02)).gains[1];
    expect(bright).toBeLessThan(0.9);
    expect(dark).toBeGreaterThan(1);
    expect(dark).toBeLessThan(1.2);
  });

  it("puts the light where people are, or in the middle when nobody is", () => {
    const n = 48 * 64;
    const plane = (v) => new Float32Array(n).fill(v);
    const skin = plane(0);
    for (let y = 14; y < 26; y++) for (let x = 6; x < 16; x++) skin[y * 48 + x] = 0.9;
    const someone = lightMap(plane(0.4), plane(0.3), plane(0.25), skin, 48, 64, 0.35);
    const at = (m, x, y) => m[y * 48 + x];
    expect(at(someone.pool, 11, 20)).toBeGreaterThan(at(someone.pool, 40, 55) + 0.4);
    expect(at(someone.fall, 40, 60)).toBeGreaterThan(at(someone.fall, 11, 20) + 0.3);
    expect(someone.lift).toBeGreaterThan(0.2);
    const nobody = lightMap(plane(0.3), plane(0.3), plane(0.3), plane(0), 48, 64, 0.35);
    expect(nobody.lift).toBe(0);
    expect(at(nobody.pool, 24, 33)).toBeGreaterThan(at(nobody.pool, 2, 2) + 0.4);
  });

  it("blurs evenly at any size without changing how bright things are", () => {
    const src = new Float32Array(40 * 40);
    src[20 * 40 + 20] = 1;
    for (const sigma of [0.4, 1, 3]) {
      const out = blur(src, 40, 40, sigma);
      expect(out.reduce((a, v) => a + v, 0)).toBeCloseTo(1, 3);
      expect(out[20 * 40 + 18]).toBeCloseTo(out[18 * 40 + 20], 6);
      let spread = 0;
      for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) spread += out[y * 40 + x] * (x - 20) ** 2;
      expect(Math.sqrt(spread)).toBeCloseTo(sigma, 1);
    }
  });
});
