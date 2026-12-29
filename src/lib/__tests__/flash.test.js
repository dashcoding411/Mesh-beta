import { describe, expect, it } from "vitest";
import { developColour, colourTable, lightness, look, luma, toLab, toLinear } from "../filmColour.js";
import { daylight, develop } from "../flash.js";
import { lightFor } from "../flashPeople.js";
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
    expect(lightFor(darkSkin, whiteShirt)).toBeLessThan(1.4);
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

  it("lights skin that's in deep shade, but not dark hair on it", () => {
    // Half the face in shade, five times darker, with a grey patch (a beard) on the other half.
    const shaded = { ...dim, skin: (x, y) => (x < 84 ? [46, 33, 27] : x > 100 && y > 104 ? [34, 33, 32] : [118, 84, 68]) };
    const [before, after] = [paint(shaded), lit(shaded)];
    const gap = (px) => light(px, 95, 90, 2) - light(px, 72, 90, 2);
    expect(gap(after)).toBeLessThan(gap(before) * 0.7);
    expect(light(after, 72, 90, 2)).toBeGreaterThan(light(before, 72, 90, 2) + 22);
    expect(light(after, 108, 112, 2)).toBeLessThan(light(before, 108, 112, 2) + 12);
  });

  it("lights a crease in an arm, but not a strap on it", () => {
    // A bare chest, with a soft dark fold down it and a crisp black strap.
    const chest = (x, y) => {
      if (y < 145) return [118, 84, 68];
      const fold = 1 - 0.72 * Math.exp(-(((x - 76) / 8) ** 2));
      return x > 104 && x < 110 ? [22, 21, 22] : [118 * fold, 84 * fold, 68 * fold];
    };
    const bare = (x, y) => (kindAt(x, y) === "clothes" ? "skin" : kindAt(x, y));
    const [before, after] = [0, 1].map(() => paint({ ...dim, skin: chest }, bare));
    develop(after, W, H, seen(bare));
    const fold = (px) => light(px, 90, 190, 2) - light(px, 76, 190, 1);
    expect(fold(before)).toBeGreaterThan(18);
    expect(fold(after)).toBeLessThan(fold(before) * 0.7);
    expect(light(after, 107, 190, 1)).toBeLessThan(18);
  });

  it("keeps eyes dark, on small faces in a dark, hazy photo too", () => {
    const eyes = (x, y, u, v) => Math.abs(y - 114) < 2.6 && (Math.abs(x - u) < 4 || Math.abs(x - v) < 4);
    const skin = (x, y) => (eyes(x, y, 37, 51) || eyes(x, y, 128, 142) ? [38, 36, 42] : [66, 58, 63]);
    const after = paint({ ...dim, room: [120, 124, 136], skin }, twoAt);
    develop(after, W, H, seen(twoAt));
    expect(light(after, 44, 124, 2)).toBeGreaterThan(55);
    expect(light(after, 37, 114, 0)).toBeLessThan(38);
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
    expect(light(after, 90, 100)).toBeLessThan(70);
  });

  it("leaves two people their own skin", () => {
    const skin = (x) => (x < 90 ? [150, 112, 94] : [84, 58, 46]);
    const [before, after] = [0, 1].map(() => paint({ ...dim, skin }, twoAt));
    develop(after, W, H, seen(twoAt));
    const gap = (px) => light(px, 44, 119, 2) - light(px, 135, 119, 2);
    expect(gap(after)).toBeGreaterThan(gap(before) * 0.3);
    expect(gap(after)).toBeLessThan(gap(before)); // some of it was the light
  });

  it("makes skin gleam, with no hard edge to it", () => {
    const after = lit(dim);
    const face = [];
    let step = 0;
    for (let y = 76; y < 112; y++) for (let x = 74; x < 106; x++) {
      const L = light(after, x, y, 0);
      face.push(L);
      step = Math.max(step, Math.abs(L - light(after, x + 1, y, 0)), Math.abs(L - light(after, x, y + 1, 0)));
    }
    face.sort((a, b) => a - b);
    expect(face[Math.floor(face.length * 0.97)] - face[face.length >> 1]).toBeGreaterThan(4);
    expect(step).toBeLessThan(4);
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

  it("leaves no glow or ring round them", () => {
    // Dark hair against a blue sky is where one would show.
    const after = lit({ room: [120, 165, 225], skin: [96, 68, 56], hair: [20, 18, 20], clothes: [40, 42, 50] });
    const beyond = light(after, 20, 40, 2);
    for (const [x, y] of [[90, 30], [47, 60], [133, 60], [52, 84]]) expect(Math.abs(light(after, x, y, 1) - beyond)).toBeLessThan(4);
  });

  it("turns a blue sky pale, and leaves hills in the haze darker", () => {
    const px = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.set(y < 120 + 14 * Math.sin(x / 20) ? [118 + y * 0.2, 168 + y * 0.15, 232] : y < 170 ? [96, 124, 172] : [80, 120, 60], (y * W + x) * 4);
    develop(px, W, H, null);
    const [L, a, b] = lab(px, 90, 40);
    expect(L).toBeGreaterThan(82);
    expect(Math.hypot(a, b)).toBeLessThan(9);
    expect(light(px, 90, 150)).toBeLessThan(60);
  });

  it("drops the room further the darker they were, but not to solid black", () => {
    const drop = (skin) => { const c = { ...dim, skin, clothes: skin }; return light(paint(c), 20, 60) - light(lit(c), 20, 60); };
    expect(drop([60, 42, 34])).toBeGreaterThan(drop([112, 80, 64]) + 3);
    const after = lit({ ...dim, room: [22, 20, 18] });
    expect(light(after, 20, 60)).toBeGreaterThan(1);
  });

  it("adds little to a photo the phone's own flash lit", () => {
    const flashed = { room: [34, 30, 28], skin: [214, 164, 140], hair: [60, 44, 36], clothes: [150, 60, 60] };
    expect(Math.abs(light(lit(flashed), 90, 100) - light(paint(flashed), 90, 100))).toBeLessThan(5);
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
    for (const px of [nobody, off]) {
      expect(Math.abs(light(px, 90, 100) - light(before, 90, 100))).toBeLessThan(6);
      expect(px[3]).toBe(255);
    }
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

describe("the film's colour", () => {
  const asLab = (rgb) => toLab(...rgb.map(toLinear));

  it("looks colours up the same as working them out", () => {
    const table = colourTable("room");
    for (const [r, g, b] of [[0.2, 0.4, 0.6], [0.83, 0.71, 0.55], [0.05, 0.06, 0.04], [1, 1, 1]]) {
      const out = [0, 0, 0];
      look(table, r, g, b, 1, out);
      developColour("room", r, g, b).forEach((v, c) => expect(out[c]).toBeCloseTo(v, 1.6));
    }
  });

  it("gives skin its colour in the mid-tones, less as it goes bright, and never paints it on", () => {
    const tone = { hue: 48, chroma: 30, light: 60 };
    const chroma = (k) => { const [, a, b] = asLab(developColour("skin", 0.8 * k, 0.58 * k, 0.46 * k, tone)); return Math.hypot(a, b); };
    expect(chroma(1.2)).toBeLessThan(chroma(0.95));
    const [, a, b] = asLab(developColour("skin", 0.8, 0.4, 0.15, tone)); // far too orange
    expect(Math.hypot(a, b)).toBeLessThan(50);
  });

  it("keeps the whites of eyes white, and lips pinker than skin", () => {
    const tone = { hue: 46, chroma: 30, light: 60 };
    const [, a, b] = asLab(developColour("skin", 0.72, 0.71, 0.7, tone));
    expect(Math.hypot(a, b)).toBeLessThan(8);
    expect(hue(asLab(developColour("skin", 0.7, 0.42, 0.4, tone)))).toBeLessThan(hue(asLab(developColour("skin", 0.75, 0.55, 0.44, tone))) - 8);
  });

  it("stays a colour a screen can show, with black black", () => {
    for (const what of ["skin", "hair", "clothes", "room", "sky"]) for (const c of [[1, 0, 0], [0, 0, 1], [0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 0, 0]]) {
      for (const v of developColour(what, ...c)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
    }
    // Nearly: film's blacks are never quite solid.
    expect(lightness(luma(...developColour("room", 0, 0, 0).map(toLinear)))).toBeLessThan(3);
  });
});
