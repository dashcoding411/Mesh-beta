import { describe, expect, it } from "vitest";
import { crispen } from "../detail.js";
import { luma, print, printColour, printTable, toLab, toLinear } from "../filmColour.js";
import { daylight, develop } from "../flash.js";
import { lightFor } from "../flashPeople.js";
import { findFaces } from "../faces.js";
import { shineOn } from "../flashShine.js";
import { fieldSize, trace } from "../outline.js";
import { SIZE } from "../people.js";

// Someone standing in the middle of a photo, head and shoulders: what kind of thing is at (x, y).
const W = 180;
const H = 240;
const kindAt = (x, y) => {
  const [dx, dy] = [(x - 90) / 30, (y - 90) / 38];
  const face = dx * dx + dy * dy < 1;
  if (((x - 90) / 36) ** 2 + ((y - 74) / 36) ** 2 < 1 && !(face && y > 72)) return "hair";
  if (face || (Math.abs(x - 90) < 13 && y >= 120 && y < 145)) return "skin";
  if (y > 138 && Math.abs(x - 90) < 26 + (y - 138) * 0.9) return "clothes";
  return "room";
};
// Two of them, smaller, side by side: the one on the left is `left`.
const twoAt = (x, y) => (x < 90 ? kindAt(x * 1.7 + 16, (y - 60) * 1.7) : kindAt((x - 90) * 1.7 + 14, (y - 60) * 1.7));
const paint = (colours, at = kindAt) => {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const kind = at(x, y);
    const c = colours[kind];
    px.set([...(typeof c === "function" ? c(x, y) : c), 255], (y * W + x) * 4);
  }
  return px;
};
// What lib/people.js would say about them: one look at the whole photo.
const seen = (at = kindAt) => {
  const side = Math.max(W, H);
  const box = { x: W / 2 - side / 2, y: H / 2 - side / 2, side };
  const mask = new Uint8Array(SIZE * SIZE * 5);
  for (let v = 0; v < SIZE; v++) for (let u = 0; u < SIZE; u++) {
    const [x, y] = [box.x + ((u + 0.5) * side) / SIZE, box.y + ((v + 0.5) * side) / SIZE];
    if (x < 0 || x >= W) continue;
    const kind = at(x, y);
    const k = { hair: 0, skin: y < 128 ? 2 : 1, clothes: 3 }[kind];
    if (k !== undefined) mask[(v * SIZE + u) * 5 + k] = 255;
  }
  return { width: W, height: H, looks: [{ box, head: false, mask }] };
};
const dim = { room: [96, 90, 84], skin: [104, 74, 60], hair: [24, 20, 20], clothes: [60, 62, 70] };
const lit = (colours, options) => { const px = paint(colours); develop(px, W, H, seen(), options); return px; };

// The middle colour of a patch, as CIE Lab.
const lab = (px, x, y, r = 3) => {
  const sum = [0, 0, 0];
  for (let j = y - r; j <= y + r; j++) for (let i = x - r; i <= x + r; i++) for (let c = 0; c < 3; c++) sum[c] += toLinear(px[(j * W + i) * 4 + c] / 255) / (2 * r + 1) ** 2;
  return toLab(...sum);
};
const light = (...a) => lab(...a)[0];
const hue = ([, a, b]) => (Math.atan2(b, a) * 180) / Math.PI;
const spread = (values) => { const m = values.reduce((a, b) => a + b, 0) / values.length; return Math.sqrt(values.reduce((a, b) => a + (b - m) ** 2, 0) / values.length); };

describe("the Rolls flash", () => {
  it("lights the person and lets a dim room fall back", () => {
    const before = paint(dim);
    const after = lit(dim);
    expect(light(after, 90, 100)).toBeGreaterThan(light(before, 90, 100) + 14);
    expect(light(after, 90, 100)).toBeLessThan(72);
    expect(light(after, 20, 60)).toBeLessThan(light(before, 20, 60) - 8);
  });

  it("doesn't take dark skin for a dark photo", () => {
    const [darkSkin, whiteShirt] = [0.06, 0.75];
    expect(lightFor(darkSkin, whiteShirt)).toBeLessThan(1.8);
    expect(lightFor(darkSkin, whiteShirt)).toBeGreaterThan(1.3); // but it's lit
    expect(lightFor(darkSkin, 0.08)).toBeGreaterThan(3);
    // And in a whole photo: still plainly darker than the shirt, which isn't burnt out.
    const after = lit({ ...dim, skin: [84, 58, 46], clothes: [226, 224, 220] });
    expect(light(after, 90, 100)).toBeLessThan(50);
    expect(light(after, 90, 200)).toBeLessThan(99);
  });

  it("evens out light from one side", () => {
    const sided = { ...dim, skin: (x) => { const k = 0.62 + (0.76 * (x - 60)) / 60; return [130 * k, 94 * k, 76 * k]; } };
    const gap = (px) => light(px, 110, 100) - light(px, 70, 100);
    expect(gap(paint(sided))).toBeGreaterThan(15);
    expect(gap(lit(sided))).toBeLessThan(gap(paint(sided)) * 0.7);
  });

  it("lights skin that's in deep shade more than the rest of it", () => {
    const shaded = { ...dim, skin: (x) => (x < 84 ? [46, 33, 27] : [118, 84, 68]) }; // five times darker
    const [before, after] = [paint(shaded), lit(shaded)];
    const more = (x) => light(after, x, 90, 2) - light(before, x, 90, 2);
    expect(more(70)).toBeGreaterThan(18);
    expect(more(70)).toBeGreaterThan(more(108) + 2);
  });

  it("keeps eyes dark, on small faces in a dark, hazy photo too", () => {
    const eyes = (x, y, u, v) => Math.abs(y - 114) < 2.6 && (Math.abs(x - u) < 4 || Math.abs(x - v) < 4);
    const skin = (x, y) => (eyes(x, y, 37, 51) || eyes(x, y, 128, 142) ? [38, 36, 42] : [66, 58, 63]);
    const after = paint({ ...dim, room: [120, 124, 136], skin }, twoAt);
    develop(after, W, H, seen(twoAt));
    expect(light(after, 44, 124, 2)).toBeGreaterThan(48);
    expect(light(after, 37, 114, 0)).toBeLessThan(light(after, 44, 124, 2) - 18);
  });

  it("gives skin the sky turned grey its colour back, and leaves hair black", () => {
    const skin = (x) => { const t = Math.min(1, Math.max(0, (x - 78) / 14)); return [98 + 34 * t, 97 + 3 * t, 104 - 20 * t]; };
    const [before, after] = [0, 1].map(() => paint({ ...dim, skin }));
    develop(after, W, H, seen());
    const colour = (px, x, y) => { const [, a, b] = lab(px, x, y); return Math.hypot(a, b); };
    expect(colour(before, 70, 96)).toBeLessThan(6);
    expect(colour(after, 70, 96)).toBeGreaterThan(18);
    expect(hue(lab(after, 70, 96))).toBeGreaterThan(20);
    expect(colour(after, 90, 48)).toBeLessThan(6);
  });

  it("judges a face by itself, not against shoulders in shade", () => {
    const skin = (x, y) => (y < 128 ? [150, 112, 94] : [60, 43, 36]);
    const bare = (x, y) => (kindAt(x, y) === "clothes" ? "skin" : kindAt(x, y));
    const after = paint({ ...dim, skin }, bare);
    develop(after, W, H, seen(bare));
    expect(light(after, 72, 112)).toBeLessThan(73); // (off to the side of the flash's shine)
  });

  it("leaves two people their own skin", () => {
    const skin = (x) => (x < 90 ? [150, 112, 94] : [84, 58, 46]);
    const [before, after] = [0, 1].map(() => paint({ ...dim, skin }, twoAt));
    develop(after, W, H, seen(twoAt));
    const gap = (px) => light(px, 44, 119, 2) - light(px, 135, 119, 2);
    expect(gap(after)).toBeGreaterThan(gap(before) * 0.3);
    expect(gap(after)).toBeLessThan(gap(before)); // some of it was the light
  });

  it("draws out a shine that's there, and adds none to a real flash photo", () => {
    // A forehead with a soft pale shine on it, and one without.
    const shiny = { ...dim, skin: (x, y) => { const k = Math.exp(-(((x - 90) / 5) ** 2) - ((y - 92) / 5) ** 2); return [104 + 46 * k, 74 + 52 * k, 60 + 54 * k]; } };
    const [before, after, plain] = [paint(shiny), ...[shiny, dim].map((c) => lit(c, { flash: "real" }))];
    const stands = (px) => light(px, 90, 92, 1) - light(px, 74, 104, 2);
    expect(stands(after)).toBeGreaterThan(stands(before) + 4);
    expect(Math.abs(stands(plain))).toBeLessThan(2);
  });

  it("takes coloured light off skin", () => {
    const stage = { room: [40, 40, 130], skin: [112, 78, 142], hair: [22, 16, 60], clothes: [30, 34, 110] };
    expect(hue(lab(paint(stage), 90, 100))).toBeLessThan(0); // purple
    const after = lab(lit(stage), 90, 100);
    expect(hue(after)).toBeGreaterThan(20);
    expect(hue(after)).toBeLessThan(70);
  });

  it("keeps black hair black and white shirts white", () => {
    const after = lit({ ...dim, clothes: [214, 214, 214] });
    expect(light(after, 90, 48)).toBeLessThan(16);
    const [L, a, b] = lab(after, 90, 200);
    expect(L).toBeGreaterThan(84);
    expect(Math.hypot(a, b)).toBeLessThan(14);
  });

  it("lights the shade on a coloured shirt, but not a black bag beside a white one", () => {
    const blue = { ...dim, clothes: (x) => (x < 90 ? [70, 96, 170] : [34, 47, 84]) };
    const more = (colours, x) => light(lit(colours), x, 205) - light(paint(colours), x, 205);
    expect(more(blue, 108)).toBeGreaterThan(10);
    const bag = { ...dim, clothes: (x) => (x < 90 ? [214, 214, 214] : [24, 24, 25]) };
    expect(light(lit(bag), 112, 205)).toBeLessThan(14);
  });

  it("takes the lamps' yellow off a white shirt, but leaves a yellow one yellow", () => {
    const shirt = { ...dim, skin: [140, 96, 58], clothes: [190, 172, 140] };
    const colour = (px) => { const [, a, b] = lab(px, 72, 205); return Math.hypot(a, b); };
    expect(colour(lit(shirt))).toBeLessThan(colour(paint(shirt)) * 0.75);
    const yellow = { ...shirt, clothes: [214, 170, 40] };
    expect(colour(lit(yellow))).toBeGreaterThan(colour(paint(yellow)) * 0.9);
  });

  it("leaves no ring round them: the room falls away gently", () => {
    // Dark hair against a plain bright wall is where one would show.
    const after = lit({ room: [150, 150, 150], skin: [96, 68, 56], hair: [20, 18, 20], clothes: [40, 42, 50] });
    const out = Array.from({ length: 9 }, (_, i) => light(after, 48 - i * 5, 74, 1));
    for (let i = 1; i < out.length; i++) expect(Math.abs(out[i] - out[i - 1])).toBeLessThan(3);
    expect(out[8]).toBeLessThan(light(paint({ ...dim, room: [150, 150, 150] }), 8, 74, 1)); // and it is darker
  });

  it("leaves a blue sky pale, but still blue", () => {
    const px = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.set(y < 140 ? [118 + y * 0.2, 168 + y * 0.15, 232] : [80, 120, 60], (y * W + x) * 4);
    const before = lab(px, 90, 40);
    develop(px, W, H, null);
    const after = lab(px, 90, 40);
    expect(Math.abs(after[0] - before[0])).toBeLessThan(18);
    expect(Math.abs(hue(after) - hue(before))).toBeLessThan(20);
    const [was, is] = [before, after].map(([, a, b]) => Math.hypot(a, b));
    expect(is).toBeGreaterThan(was * 0.35);
    expect(is).toBeLessThan(was);
  });

  it("darkens a bright room more than a dim one, and never to solid black", () => {
    const drop = (room) => { const c = { ...dim, room }; return Math.log(luma(...[0, 1, 2].map((k) => toLinear(paint(c)[(60 * W + 20) * 4 + k] / 255))) / luma(...[0, 1, 2].map((k) => toLinear(lit(c)[(60 * W + 20) * 4 + k] / 255)))); };
    expect(drop([150, 144, 136])).toBeGreaterThan(drop([60, 56, 52]) + 0.1);
    expect(light(lit({ ...dim, room: [30, 28, 26] }), 20, 60)).toBeGreaterThan(1);
  });

  it("keeps black clothes black at night, and a daylight photo's blacks a little soft", () => {
    const night = { ...dim, clothes: [16, 16, 18] };
    expect(light(lit(night), 90, 205)).toBeLessThan(6);
    // Grass and trees with something nearly black among them.
    const outside = { room: (x, y) => (y > 200 && x < 40 ? [10, 12, 9] : [80, 120, 60]), skin: [120, 86, 70], hair: [60, 44, 34], clothes: [120, 48, 48] };
    expect(light(lit(outside), 18, 222)).toBeGreaterThan(5);
  });

  it("only exposes a photo the phone's own flash lit: one exposure, nobody relit", () => {
    // Dark all round, them a little under, and one side of the face in the flash's own shade.
    const flashed = { room: [26, 23, 22], skin: (x) => (x < 78 ? [120, 86, 70] : [160, 118, 98]), hair: [48, 36, 30], clothes: [120, 48, 48] };
    const [before, real] = [paint(flashed), lit(flashed, { flash: "real" })];
    expect(light(real, 98, 100)).toBeGreaterThan(light(before, 98, 100) + 4); // brighter
    expect(light(real, 98, 100)).toBeLessThan(76);
    const shape = (px) => light(px, 84, 118, 1) - light(px, 72, 118, 1);
    expect(shape(real)).toBeGreaterThan(shape(before) * 0.85); // its shadows stay
    expect(light(real, 20, 60)).toBeLessThan(10); // and the night stays dark
  });

  it("works the flash out by day, as a phone's own hardly shows", () => {
    const outside = { room: [118, 168, 232], skin: [96, 68, 56], hair: [30, 26, 24], clothes: [200, 200, 200] };
    expect(Array.from(lit(outside, { flash: "real" }))).toEqual(Array.from(lit(outside)));
  });

  it("is clean: no grain", () => {
    const after = lit(dim);
    const wall = [];
    for (let x = 12; x < 40; x++) for (let y = 30; y < 58; y++) { const i = (y * W + x) * 4; wall.push(luma(after[i], after[i + 1], after[i + 2])); }
    expect(spread(wall)).toBeLessThan(1.2);
  });

  it("copes with nobody there, and with the flash off", () => {
    const [before, nobody, off] = [paint(dim), paint(dim), paint(dim)];
    develop(nobody, W, H, null);
    develop(off, W, H, seen(), { flash: false });
    for (const px of [nobody, off]) expect(px[3]).toBe(255);
    expect(Math.abs(light(off, 90, 100) - light(before, 90, 100))).toBeLessThan(6);
    expect(light(nobody, 90, 100)).toBeLessThan(light(before, 90, 100) + 16);
    // A tiny picture doesn't trip it.
    expect(() => develop(new Uint8ClampedArray(9 * 7 * 4).fill(90), 9, 7, null)).not.toThrow();
  });

  it("tells day from night", () => {
    const flat = (r, g, b) => [r, g, b].map((v) => new Float32Array(900).fill(v / 255));
    expect(daylight(flat(120, 170, 235))).toBeGreaterThan(0.9); // sky
    expect(daylight(flat(80, 130, 60))).toBeGreaterThan(0.9); // grass
    expect(daylight(flat(60, 52, 46))).toBe(0); // a dim room
    expect(daylight(flat(240, 226, 200))).toBeLessThanOrEqual(0.3); // a bright one
  });
});

describe("the flash's shine", () => {
  // A face, as light in logs: eyes, brows, a mouth and the shade under a nose, tilted by `turn`.
  const [w, h] = [160, 180];
  const draw = (turn = 0, { bare = false, aside = 0 } = {}) => {
    const lg = new Float32Array(w * h);
    const skin = new Float32Array(w * h);
    const d = 30;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const [dx, dy] = [(x - 80) / d, (y - 76) / d];
      const [u, v] = [dx * Math.cos(turn) + dy * Math.sin(turn), dy * Math.cos(turn) - dx * Math.sin(turn)];
      const spot = (cx, cy, rx, ry) => Math.exp(-(((u - cx) / rx) ** 2) - ((v - cy) / ry) ** 2);
      skin[y * w + x] = ((u - aside) / 1.05) ** 2 + ((v - 0.45) / 1.45) ** 2 < 1 ? 1 : 0;
      lg[y * w + x] = -1.5 - (bare ? 0 : 1.3 * (spot(-0.5, 0, 0.2, 0.1) + spot(0.5, 0, 0.2, 0.1)) + 0.5 * (spot(-0.52, -0.3, 0.26, 0.06) + spot(0.52, -0.3, 0.26, 0.06)) + 0.7 * spot(0, 1.1, 0.34, 0.07) + 0.35 * (spot(-0.14, 0.7, 0.07, 0.05) + spot(0.14, 0.7, 0.07, 0.05)));
    }
    return { lg, skin };
  };
  const shine = ({ lg, skin }, head = skin) => shineOn({ s: skin, skin, head, m: skin }, { w, h, lg }, new Float32Array(w * h).fill(-1.5), 9).gloss;
  const at = (g, u, v) => { let sum = 0; for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) sum += g[(Math.round(76 + v * 30) + y) * w + Math.round(80 + u * 30) + x] / 25; return sum; };

  it("finds the eyes, however the head's tilted, and says when it can't", () => {
    for (const turn of [0, 0.3, -0.35]) {
      const { lg, skin } = draw(turn);
      const [f] = findFaces({ light: lg, face: skin }, w, h);
      expect(Math.hypot(f.x - 80, f.y - 76)).toBeLessThan(5);
      expect(Math.abs(f.d - 30)).toBeLessThan(5);
      expect(Math.abs(f.turn - turn)).toBeLessThan(0.15);
      expect(f.seen).toBe(true);
    }
    const { lg, skin } = draw(0, { bare: true });
    expect(findFaces({ light: lg, face: skin }, w, h)[0].seen).toBe(false);
    expect(findFaces({ light: lg, face: new Float32Array(w * h) }, w, h)).toEqual([]);
  });

  it("lands on the forehead, nose and cheekbones, not the eyes, mouth or jaw", () => {
    const g = shine(draw());
    for (const [u, v] of [[0, -0.55], [0, 0.52], [0.5, 0.45], [-0.5, 0.45]]) expect(at(g, u, v)).toBeGreaterThan(0.2);
    for (const [u, v] of [[0.5, 0], [-0.5, 0], [0, 1.1], [0.85, 0.9], [-0.85, 0.9]]) expect(at(g, u, v)).toBeLessThan(0.15);
  });

  it("moves round as the head turns", () => {
    // More cheek on the right of their eyes means they're looking left, so that cheek faces us.
    const g = shine(draw(0, { aside: 0.28 }));
    expect(at(g, 0.55, 0.45) + at(g, 0.7, 0.45)).toBeGreaterThan(at(g, -0.55, 0.45) + at(g, -0.7, 0.45) + 0.1);
  });

  it("runs along the middle of an arm, and leaves its edges", () => {
    const skin = Float32Array.from({ length: w * h }, (_, i) => (Math.abs((i % w) - 80) < 18 && i / w > 10 && i / w < 170 ? 1 : 0));
    const lg = Float32Array.from({ length: w * h }, (_, i) => -1.5 + 0.12 * Math.exp(-((((i % w) - 80) / 7) ** 2)));
    const g = shine({ lg, skin }, new Float32Array(w * h));
    const across = (x) => g[90 * w + x];
    expect(across(80)).toBeGreaterThan(0.2);
    expect(across(80)).toBeGreaterThan(4 * across(68));
    expect(across(40)).toBe(0);
  });
});

describe("cleaning a photo and making it crisp", () => {
  // Grey, then lighter grey, with the edge between them `soft` pixels wide, and some noise.
  const [w, h] = [256, 192];
  let seed = 7;
  const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const draw = (soft, by) => {
    const px = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = 80 + 90 / (1 + Math.exp((128 - x) / soft));
      px.set([v + by * noise(), v + by * noise(), v + by * noise(), 255], (y * w + x) * 4);
    }
    return px;
  };
  const grey = (px, x, y) => px[(y * w + x) * 4 + 1];
  const patch = (px) => spread(Array.from({ length: 900 }, (_, i) => grey(px, 20 + (i % 30), 60 + ((i / 30) | 0))));

  it("takes the noise off", () => {
    const [before, after] = [draw(1, 24), draw(1, 24)];
    crispen(after, w, h);
    expect(patch(after)).toBeLessThan(patch(before) * 0.45);
    // And the edge is still there, just as strong.
    expect(grey(after, 150, 90) - grey(after, 106, 90)).toBeGreaterThan(80);
  });

  it("sharpens a soft edge on people, with no halo either side", () => {
    const everyone = { row() {}, at(x, out) { out[0] = 1; out[1] = 0; } };
    const [before, after] = [draw(1.5, 1), draw(1.5, 1)];
    crispen(after, w, h, everyone);
    const row = (px) => Array.from({ length: w }, (_, x) => { let sum = 0; for (let y = 40; y < 150; y++) sum += grey(px, x, y); return sum / 110; });
    const steepest = (r) => Math.max(...r.slice(1).map((v, i) => v - r[i]));
    expect(steepest(row(after))).toBeGreaterThan(steepest(row(before)) * 1.1);
    expect(Math.max(...row(after))).toBeLessThan(176);
    expect(Math.min(...row(after))).toBeGreaterThan(74);
  });
});

describe("the outline of people", () => {
  it("follows what the looks saw, at the photo's own edges", () => {
    const px = paint(dim);
    const { w, h } = fieldSize(W, H);
    expect([w, h]).toEqual([W, H]);
    expect(fieldSize(3000, 4000)).toEqual({ w: 576, h: 768 });
    const rgb = [0, 1, 2].map((c) => Float32Array.from({ length: w * h }, (_, i) => px[i * 4 + c] / 255));
    const maps = trace(seen(), rgb, w, h);
    let [both, either] = [0, 0];
    for (let i = 0; i < w * h; i++) {
      const yes = maps.hair[i] + maps.skin[i] + maps.rest[i] > 0.5;
      const really = kindAt(i % w, (i / w) | 0) !== "room";
      if (yes && really) both++;
      if (yes || really) either++;
    }
    expect(both / either).toBeGreaterThan(0.97);
    const at = (m, x, y) => m[y * w + x];
    expect(at(maps.skin, 90, 100)).toBeGreaterThan(0.95);
    expect(at(maps.hair, 90, 48)).toBeGreaterThan(0.95);
    expect(at(maps.rest, 90, 200)).toBeGreaterThan(0.95);
  });

  it("doesn't take a patch of wall for somebody", () => {
    // The model is sometimes quite sure that bits of a plain wall are clothes.
    const patch = (x, y) => (x > 8 && x < 30 && y > 50 && y < 96) || (x > 150 && x < 168 && y > 60 && y < 84);
    const card = (x, y) => (x > 70 && x < 78 && y > 170 && y < 178) || (x > 100 && x < 108 && y > 190 && y < 198); // and not of a lanyard
    const px = paint(dim);
    const rgb = [0, 1, 2].map((c) => Float32Array.from({ length: W * H }, (_, i) => px[i * 4 + c] / 255));
    const maps = trace(seen((x, y) => (patch(x, y) ? "clothes" : card(x, y) ? "room" : kindAt(x, y))), rgb, W, H);
    for (const [x, y] of [[19, 72], [159, 72]]) expect(maps.rest[y * W + x]).toBeLessThan(0.05);
    expect(maps.rest[174 * W + 74]).toBeGreaterThan(0.5);
    expect(maps.rest[200 * W + 90]).toBeGreaterThan(0.95);
  });
});

describe("the print", () => {
  const asLab = (rgb) => toLab(...rgb.map(toLinear));
  const chroma = ([, a, b]) => Math.hypot(a, b);

  it("looks colours up the same as working them out", () => {
    const table = printTable(0);
    for (const c of [[0.2, 0.4, 0.6], [0.83, 0.71, 0.55], [0.05, 0.06, 0.04], [1, 1, 1], [1.2, 1.1, 0.9]]) {
      const out = [0, 0, 0];
      print(table, ...c, out);
      printColour(...c).forEach((v, k) => expect(out[k]).toBeCloseTo(v, 1.6));
    }
  });

  it("has real blacks, more contrast, and whites that stay white", () => {
    const L = (v) => asLab(printColour(v, v, v))[0];
    const plain = (v) => asLab([v, v, v])[0];
    expect(L(0)).toBeLessThan(1);
    expect(L(0.12)).toBeLessThan(plain(0.12) - 3);
    expect(L(0.65)).toBeGreaterThan(plain(0.65) + 3);
    expect(L(1)).toBeGreaterThan(96);
    expect(chroma(asLab(printColour(1, 1, 1)))).toBeLessThan(6);
    expect(L(1.25)).toBeGreaterThanOrEqual(L(1)); // brighter than a screen can show just stays white
  });

  it("keeps skin a colour skin has", () => {
    // Fair, brown and dark skin come out warm, and not fake tan.
    for (const c of [[0.86, 0.68, 0.58], [0.66, 0.47, 0.36], [0.42, 0.28, 0.21]]) {
      const lab = asLab(printColour(...c));
      expect(hue(lab)).toBeGreaterThan(38);
      expect(hue(lab)).toBeLessThan(64);
      expect(chroma(lab)).toBeLessThan(48);
    }
    const orange = asLab(printColour(0.85, 0.5, 0.25));
    expect(chroma(orange)).toBeLessThan(chroma(asLab([0.85, 0.5, 0.25])) * 1.05); // where other colours get a fifth more
    // Lips stay pinker than the skin round them.
    expect(hue(asLab(printColour(0.7, 0.42, 0.4)))).toBeLessThan(hue(asLab(printColour(0.75, 0.55, 0.44))) - 6);
  });

  it("makes colours richer, and leaves greys alone", () => {
    expect(chroma(asLab(printColour(0.35, 0.5, 0.7)))).toBeGreaterThan(chroma(asLab([0.35, 0.5, 0.7])) * 1.1);
    expect(chroma(asLab(printColour(0.5, 0.5, 0.5)))).toBeLessThan(5);
  });

  it("stays a colour a screen can show", () => {
    for (const day of [0, 1]) for (const c of [[1.3, 0, 0], [0, 0, 1.3], [0, 1, 0], [1, 1, 0], [1.3, 1.3, 1.3], [0, 0, 0]]) {
      for (const v of printColour(...c, day)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
    }
  });
});
