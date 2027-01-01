import { describe, expect, it, vi } from "vitest";
import { crispen } from "@/lib/camera/look/detail";
import { lightness, luma, luminance, personColour, print, printColour, printTable, toLab, toLinear, toSrgb } from "@/lib/camera/look/filmColour";
import { develop } from "@/lib/camera/look/flash";
import { litFrom } from "@/lib/camera/look/flashCloth";
import { lightFor, lightPeople, peopleIn } from "@/lib/camera/look/flashPeople";
import { findFaces } from "@/lib/camera/look/faces";
import { glints, noseOf, shineOn, turnOf } from "@/lib/camera/look/flashShine";
import { fieldSize, trace } from "@/lib/camera/look/outline";
import { fitOutline } from "@/lib/camera/look/outlineFit";
import { SIZE } from "@/lib/camera/look/people";
import { RECIPES, STEPS } from "@/lib/camera/look/recipes";
import { lookBehind, mixFor, pinkIn, roomTable } from "@/lib/camera/look/scene";

vi.setConfig({ testTimeout: 60_000 }); // each photo takes a moment to develop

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
// What look/people.js would say about them: one look at the whole photo.
// `unsure(x, y)` is where it half sees somebody who's really there.
const seen = (at = kindAt, unsure = () => false) => {
  const side = Math.max(W, H);
  const box = { x: W / 2 - side / 2, y: H / 2 - side / 2, side };
  const mask = new Uint8Array(SIZE * SIZE * 5);
  for (let v = 0; v < SIZE; v++) for (let u = 0; u < SIZE; u++) {
    const [x, y] = [box.x + ((u + 0.5) * side) / SIZE, box.y + ((v + 0.5) * side) / SIZE];
    if (x < 0 || x >= W) continue;
    const kind = at(x, y);
    const k = { hair: 0, skin: y < 128 ? 2 : 1, clothes: 3 }[kind];
    if (k !== undefined) mask[(v * SIZE + u) * 5 + k] = 255;
    else if (unsure(x, y)) mask[(v * SIZE + u) * 5 + unsure(x, y)] = 90;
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
  it("lights the person, lets a pale wall fall back and leaves a dim room dim", () => {
    const before = paint(dim);
    const after = lit(dim);
    expect(light(after, 90, 100)).toBeGreaterThan(light(before, 90, 100) + 14);
    expect(light(after, 90, 100)).toBeLessThan(76);
    expect(light(after, 20, 60)).toBeLessThan(light(before, 20, 60) + 1);
    const wall = { ...dim, room: [176, 168, 158] };
    expect(light(lit(wall), 20, 60)).toBeLessThan(light(paint(wall), 20, 60) - 8);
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
    expect(gap(lit(sided))).toBeLessThan(gap(paint(sided)) * 0.8);
  });

  it("lights skin that's in deep shade more than the rest of it", () => {
    const shaded = { ...dim, skin: (x) => (x < 84 ? [46, 33, 27] : [118, 84, 68]) }; // five times darker
    const [before, after] = [paint(shaded), lit(shaded)];
    const more = (x) => luminance(light(after, x, 90, 2)) / luminance(light(before, x, 90, 2));
    expect(more(70)).toBeGreaterThan(2.2);
    expect(more(70)).toBeGreaterThan(more(108) * 1.2);
  });

  it("keeps eyes dark, on small faces in a dark, hazy photo too", () => {
    const eyes = (x, y, u, v) => Math.abs(y - 114) < 1.6 && (Math.abs(x - u) < 2.6 || Math.abs(x - v) < 2.6);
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
    expect(gap(after)).toBeGreaterThan(gap(before) * 0.25);
    expect(gap(after)).toBeLessThan(gap(before)); // some of it was the light
  });

  it("keeps the shine a real flash left, and adds none", () => {
    // A forehead with a soft pale shine on it, and one without.
    const shiny = { ...dim, skin: (x, y) => { const k = Math.exp(-(((x - 90) / 5) ** 2) - ((y - 92) / 5) ** 2); return [104 + 46 * k, 74 + 52 * k, 60 + 54 * k]; } };
    const [before, after, plain] = [paint(shiny), ...[shiny, dim].map((c) => lit(c, { flash: "real" }))];
    const stands = (px) => light(px, 90, 92, 1) - light(px, 74, 104, 2);
    expect(stands(after)).toBeGreaterThan(stands(before) * 0.85);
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
    expect(L).toBeGreaterThan(82);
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
    expect(colour(lit(shirt))).toBeLessThan(colour(paint(shirt)) * 0.9);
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

  it("keeps whatever's right behind them darker than they are, and the rest of the room darker still", () => {
    const after = lit({ ...dim, room: [176, 170, 164] });
    const [skin, near, far] = [light(after, 90, 100), light(after, 46, 100), light(after, 8, 20)];
    expect(near).toBeLessThan(skin - 4);
    expect(far).toBeLessThan(near - 3);
  });

  it("darkens a bright room more than a dim one, and never to solid black", () => {
    const there = (px) => luma(...[0, 1, 2].map((k) => toLinear(px[(60 * W + 20) * 4 + k] / 255)));
    const drop = (room) => Math.log(there(paint({ ...dim, room })) / there(lit({ ...dim, room })));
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
    const flashed = { room: [26, 23, 22], skin: (x) => (x < 78 ? [86, 61, 50] : [116, 85, 70]), hair: [48, 36, 30], clothes: [120, 48, 48] };
    const [before, real] = [paint(flashed), lit(flashed, { flash: "real" })];
    expect(light(real, 98, 100)).toBeGreaterThan(light(before, 98, 100) + 4); // brighter
    expect(light(real, 98, 100)).toBeLessThan(76);
    const shape = (px) => light(px, 84, 118, 1) - light(px, 72, 118, 1);
    expect(shape(real)).toBeGreaterThan(shape(before) * 0.7); // most of its shadows stay
    expect(light(real, 20, 60)).toBeLessThan(10); // and the night stays dark
  });

  it("works the flash out by day, as a phone's own hardly shows", () => {
    const outside = { room: [118, 168, 232], skin: [96, 68, 56], hair: [30, 26, 24], clothes: [200, 200, 200] };
    expect(Array.from(lit(outside, { flash: "real" }))).toEqual(Array.from(lit(outside)));
  });

  it("is clean: no grain", () => {
    const after = lit(dim);
    const wall = []; // (each pixel next to the one beside it, as the light on it falls away)
    for (let x = 12; x < 40; x++) for (let y = 30; y < 58; y++) { const i = (y * W + x) * 4; wall.push(luma(after[i], after[i + 1], after[i + 2]) - luma(after[i + 4], after[i + 5], after[i + 6])); }
    expect(spread(wall)).toBeLessThan(0.8);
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

  it("throws a shadow to one side on a wall right behind, and none outdoors", () => {
    const wall = { ...dim, room: [150, 144, 136] };
    const after = lit(wall);
    expect(light(after, 51, 74, 0)).toBeLessThan(light(after, 129, 74, 0) - 5); // just left of their head, and just right
    const outside = lit({ ...wall, room: [118, 168, 232] });
    expect(Math.abs(light(outside, 51, 74, 0) - light(outside, 129, 74, 0))).toBeLessThan(4);
  });

  it("goes by faces for how much light to give, however much arm there is", () => {
    // Bare arms and shoulders in the dark, and a face with a lamp on it.
    const bare = (x, y) => (kindAt(x, y) === "clothes" ? "skin" : kindAt(x, y));
    const faceWith = (body) => { const px = paint({ ...dim, skin: (x, y) => (y < 128 ? [120, 86, 70] : body) }, bare); develop(px, W, H, seen(bare)); return light(px, 72, 112, 2); };
    expect(Math.abs(faceWith([30, 21, 18]) - faceWith([120, 86, 70]))).toBeLessThan(4);
  });

  it("finds a bit of an arm the outline missed, by its colour, and leaves a wall of another alone", () => {
    // Skin runs on past the outline on the right, as the shaded side of a hand round a glass does.
    const missed = (x, y) => y > 92 && y < 108 && x > 110 && x < 125;
    const colours = { room: (x, y) => (missed(x, y) ? [104, 74, 60] : [62, 78, 96]), skin: [104, 74, 60], hair: [24, 20, 20], clothes: [60, 62, 70] };
    const after = paint(colours);
    develop(after, W, H, seen(kindAt, (x, y) => missed(x, y) && 1));
    expect(light(after, 119, 100, 1)).toBeGreaterThan(light(paint(colours), 119, 100, 1) + 14);
    expect(light(after, 140, 110)).toBeLessThan(light(paint(colours), 140, 110) + 2);
  });

  it("mends a seam the outline leaves across a shirt, where the photo has no edge", () => {
    const seam = (x, y) => (kindAt(x, y) === "clothes" && Math.abs(y - 200) < 5 && x > 70 && x < 112 ? "room" : kindAt(x, y));
    const colours = { ...dim, room: [150, 144, 136], clothes: [92, 60, 66] };
    const px = paint({ ...colours, room: (x, y) => (kindAt(x, y) === "clothes" ? colours.clothes : colours.room) }, seam);
    develop(px, W, H, seen(seam, (x, y) => kindAt(x, y) === "clothes" && 3));
    expect(Math.abs(light(px, 90, 200, 1) - light(px, 90, 215, 1))).toBeLessThan(3);
  });

  it("turns hair that a stage light made blue back to black or brown, and never green", () => {
    const after = lit({ room: [40, 40, 130], skin: [112, 78, 142], hair: [30, 26, 96], clothes: [30, 34, 110] });
    const [L, a, b] = lab(after, 90, 48);
    expect(L).toBeLessThan(30);
    expect(Math.hypot(a, b)).toBeLessThan(16);
    expect(a).toBeGreaterThan(-2);
  });

  it("doesn't turn black or grey hair brown, however light the sun makes it, and leaves fair hair golden", () => {
    const colour = (hair) => { const [, a, b] = lab(lit({ ...dim, room: [118, 168, 232], skin: [120, 86, 70], hair }), 90, 46); return Math.hypot(a, b); };
    expect(colour([84, 82, 81])).toBeLessThan(6);
    expect(colour([150, 118, 72])).toBeGreaterThan(16);
  });

  it("keeps a flash photo's hair its own colour", () => {
    const night = { room: [26, 23, 22], skin: [160, 118, 98], hair: [150, 112, 70], clothes: [120, 48, 48] };
    const [, a, b] = lab(lit(night, { flash: "real" }), 90, 46);
    expect(Math.hypot(a, b)).toBeGreaterThan(16);
  });

  it("leaves red lipstick red", () => {
    const lips = (x, y) => ((x - 90) / 9) ** 2 + ((y - 109) / 4) ** 2 < 1;
    const after = lit({ ...dim, skin: (x, y) => (lips(x, y) ? [150, 22, 26] : [150, 112, 94]) });
    const [L, a] = lab(after, 90, 109, 1);
    expect(a).toBeGreaterThan(45);
    expect(L).toBeGreaterThan(25);
  });

  it("keeps a beard dark and its own colour, and lights the shade beside it", () => {
    // A black beard, and a shadow the colour of skin across one cheek.
    const beard = (x, y) => y > 112 && y < 126 && Math.abs(x - 90) < 11;
    const shade = (x, y) => x > 98 && y > 92 && y < 106;
    const face = { ...dim, skin: (x, y) => (beard(x, y) ? [30, 27, 27] : shade(x, y) ? [70, 42, 30] : [150, 112, 94]) };
    const [before, after] = [paint(face), lit(face)];
    const gap = (px, x, y) => light(px, 78, 98, 2) - light(px, x, y, 2);
    expect(gap(after, 90, 119)).toBeGreaterThan(gap(before, 90, 119) * 0.8);
    const [, a, b] = lab(after, 90, 119, 2);
    expect(Math.hypot(a, b)).toBeLessThan(14);
    expect(gap(after, 106, 99)).toBeLessThan(gap(before, 106, 99) * 0.85);
  });

  it("whitens a white shirt in the shade of a blue sky all over, but leaves a pale blue one in the sun blue", () => {
    const outside = { room: (x, y) => (y < 120 ? [96, 156, 236] : [80, 120, 60]), skin: [92, 72, 72], hair: [30, 26, 24], clothes: (x, y) => (y < 200 ? [150, 178, 226] : [168, 178, 200]) };
    const colour = (colours, y) => { const [, a, b] = lab(lit(colours), 90, y); return Math.hypot(a, b); };
    for (const y of [186, 226]) expect(colour(outside, y)).toBeLessThan(11);
    expect(colour({ ...outside, skin: [176, 122, 88], clothes: [150, 178, 226] }, 200)).toBeGreaterThan(16);
  });

  it("shows a pale wall through thin curls as that wall, not as grey hair", () => {
    // Every third column of the outer hair is really the wall behind.
    const wall = [186, 180, 172];
    const thin = { ...dim, room: wall, hair: (x) => (x > 112 && x % 3 ? [132, 128, 124] : [18, 16, 16]) };
    const after = lit(thin);
    const [behind, curl] = [lab(after, 150, 74), lab(after, 120, 74, 2)];
    expect(curl[0]).toBeLessThan(behind[0]);
    expect(Math.abs(hue(curl) - hue(behind))).toBeLessThan(22);
  });
});

describe("skin, by the kind of night it is", () => {
  const scene = { day: 0, mid: 40, land: 40, sky: 0, glare: 0, warm: 0, blue: 0, gold: 14 };
  const printed = (more, hair = [24, 20, 20]) => {
    const px = paint({ ...dim, hair });
    const photo = { w: W, h: H, rgb: [0, 1, 2].map((c) => Float32Array.from({ length: W * H }, (_, i) => px[i * 4 + c] / 255)) };
    photo.lin = photo.rgb.map((f) => f.map(toLinear));
    photo.Y = photo.lin[0].map((_, i) => Math.max(luma(...photo.lin.map((f) => f[i])), 1e-5));
    photo.lg = photo.Y.map((y) => Math.log(Math.max(y, 0.0012)));
    return lightPeople(peopleIn(seen(), photo), photo, { scene: { ...scene, ...more }, real: false });
  };

  it("comes out moody by lamplight, and lighter anywhere else, whatever colour their hair is", () => {
    const [home, out] = [printed({}), printed({ warm: 0.6 })];
    expect(home.mix.wall).toBeGreaterThan(0.9);
    expect(out.mix.nightOut).toBeGreaterThan(0.7);
    const comesTo = ({ push, was }) => lightness(luminance(was) * Math.exp(push));
    expect(comesTo(home)).toBeGreaterThan(comesTo(out) + 3);
    expect(Math.abs(comesTo(printed({}, [150, 118, 72])) - comesTo(home))).toBeLessThan(8);
  });

  it("flushes a fair face in the shade, but not in the sun", () => {
    const [sun, shade] = [{ day: 1, land: 56 }, { day: 1, land: 30 }].map((v) => pinkIn(mixFor({ ...scene, ...v }, 48)));
    expect(shade).toBeGreaterThan(sun + 0.7);
  });
});

describe("the room behind", () => {
  const flat = (r, g, b) => [r, g, b].map((v) => new Float32Array(900).fill(v / 255));
  const day = (...c) => lookBehind(flat(...c)).day;

  it("tells day from night", () => {
    expect(day(120, 170, 235)).toBeGreaterThan(0.9); // sky
    expect(day(80, 130, 60)).toBeGreaterThan(0.9); // grass
    expect(day(60, 52, 46)).toBe(0); // a dim room
    expect(day(240, 226, 200)).toBeLessThanOrEqual(0.3); // a bright one
  });

  it("knows one kind of scene from another, and shares every photo out in full", () => {
    const room = { day: 0, mid: 40, land: 40, sky: 0, glare: 0, warm: 0, blue: 0, gold: 4 };
    const out = { day: 1, mid: 60, land: 56, sky: 0.25, glare: 0, warm: 0, blue: 10, gold: 0 };
    const most = (scene, skin) => Object.entries(mixFor(scene, skin)).sort((a, b) => b[1] - a[1])[0][0];
    expect(most(room)).toBe("room");
    expect(most({ ...room, gold: 18, mid: 56 })).toBe("wall");
    expect(most({ ...room, mid: 15 })).toBe("dark");
    expect(most({ ...room, mid: 78, warm: 0.12 })).toBe("dusk");
    expect(most({ ...room, mid: 78 })).toBe("wall"); // only bright, with no sunset in it
    expect(most({ ...room, warm: 0.6 }, 25)).toBe("nightOut");
    expect(most(out)).toBe("field");
    expect(most({ ...out, blue: 40 })).toBe("clearDay");
    expect(most({ ...out, land: 30 })).toBe("shade");
    expect(most({ ...out, sky: 0.6, glare: 0.1 })).toBe("intoSun");
    for (const d of [0, 0.4, 0.6, 1]) for (const mid of [10, 28, 50, 70, 90]) {
      const shares = Object.values(mixFor({ ...out, day: d, mid, land: mid, sky: 0.45, glare: 0.03, warm: 0.3, blue: 26, gold: 10 }, 38));
      expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
      expect(Math.min(...shares)).toBeGreaterThanOrEqual(0);
    }
  });

  it("has every recipe whole, and keeps blacks dark, whites white and greys in order", () => {
    const scene = { day: 0, mid: 40, land: 40, sky: 0, glare: 0, warm: 0, blue: 0, gold: 4 };
    for (const recipe of Object.values(RECIPES)) expect(atob(recipe).length).toBe(STEPS ** 3 * 3);
    for (const kind of [{}, { gold: 18, mid: 56 }, { mid: 15 }, { mid: 78 }, { warm: 0.6 }, { day: 1, land: 56 }, { day: 1, land: 56, blue: 40 }, { day: 1, land: 30 }, { day: 1, sky: 0.6, glare: 0.1 }]) {
      const table = roomTable({ ...scene, ...kind }, 25);
      const L = (v) => { const out = [0, 0, 0]; print(table, v, v, v, out); return toLab(...out.map(toLinear))[0]; };
      expect(L(0)).toBeLessThan(12);
      expect(L(1)).toBeGreaterThan(88);
      for (let v = 0.05; v < 1; v += 0.05) expect(L(v + 0.05)).toBeGreaterThan(L(v) - 1);
    }
  });

  it("never jumps between two photos that are nearly alike", () => {
    const scene = { day: 0.55, mid: 50, land: 46, sky: 0.4, glare: 0.03, warm: 0.3, blue: 26, gold: 10 };
    const [a, b] = [scene, { ...scene, day: 0.57, mid: 51, gold: 10.5 }].map((v) => roomTable(v, 40));
    expect(Math.max(...a.map((v, i) => Math.abs(v - b[i])))).toBeLessThan(0.12);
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
  const shine = ({ lg, skin }, head = skin) => shineOn({ s: skin, head, hair: new Float32Array(w * h), m: skin, faces: findFaces({ light: lg, face: head.map((v, i) => v * skin[i]) }, w, h) }, { w, h, lg }, new Float32Array(w * h).fill(-1.5), 9).gloss;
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
    for (const [u, v] of [[0, -0.54], [0.49, 0.59], [-0.49, 0.59]]) expect(at(g, u, v)).toBeGreaterThan(0.13);
    expect(at(g, 0, 0.52)).toBeGreaterThan(0.05);
    for (const [u, v] of [[0.5, 0], [-0.5, 0], [0, 1.1], [0.85, 0.95], [-0.85, 0.95]]) expect(at(g, u, v)).toBeLessThan(0.05);
  });

  it("knows which way a head's turned, and shines on the cheek nearer us", () => {
    const [ahead, turned] = [draw(), draw(0, { aside: 0.28 })]; // more cheek on the right of their eyes: they're looking left
    const turn = ({ lg, skin }) => turnOf(findFaces({ light: lg, face: skin }, w, h)[0], skin, w, h);
    expect(Math.abs(turn(ahead))).toBeLessThan(0.08);
    expect(turn(turned)).toBeGreaterThan(0.12);
    const g = shine(turned);
    expect(at(g, 0.55, 0.59)).toBeGreaterThan(at(g, -0.45, 0.59) + 0.1);
  });

  it("finds the tip of a nose by its own light", () => {
    const skin = new Float32Array(w * h).fill(1);
    const face = { x: 80, y: 76, d: 30, turn: 0 };
    // Bright at (0.2, 0.55), with a ridge up from it and shade under it.
    const lg = Float32Array.from({ length: w * h }, (_, i) => { const [u, v] = [((i % w) - 80) / 30, (((i / w) | 0) - 76) / 30]; return 0.5 * Math.exp(-(((u - 0.2) / 0.1) ** 2) - ((v - 0.55) / 0.1) ** 2) + 0.2 * Math.exp(-(((u - 0.15) / 0.08) ** 2) - ((v - 0.3) / 0.25) ** 2) - 0.5 * Math.exp(-(((u - 0.2) / 0.15) ** 2) - ((v - 0.78) / 0.06) ** 2); });
    const nose = noseOf(face, -0.1, skin, lg, new Float32Array(w * h), w, h);
    expect(Math.hypot(nose.u - 0.2, nose.v - 0.55)).toBeLessThan(0.1);
    expect(nose.sure).toBe(1);
  });

  it("puts a dot in an open eye, and none in one that's shut", () => {
    const face = { x: 80, y: 76, d: 60, turn: 0, seen: true, sure: 1 };
    const iris = (x, y, cx) => Math.exp(-(((x - cx) / 5) ** 2) - ((y - 76) / 5) ** 2);
    const white = (x, y, cx) => Math.exp(-(((x - cx) / 13) ** 4) - ((y - 76) / 6) ** 4);
    const open = (x, y) => -1.6 + [50, 110].reduce((sum, cx) => sum + 0.8 * white(x, y, cx) - 3 * iris(x, y, cx), 0);
    const shut = (x, y) => -1.6 - [50, 110].reduce((sum, cx) => sum + 1.5 * Math.exp(-(((x - cx) / 13) ** 4) - ((y - 78) / 1.6) ** 2), 0);
    const found = glints([face], open, w, h, 1);
    expect(found.length).toBe(2);
    for (const [k, cx] of [50, 110].entries()) expect(Math.hypot(found[k].x - cx, found[k].y - 76)).toBeLessThan(4);
    expect(glints([face], shut, w, h, 1)).toEqual([]);
  });

  it("runs along the middle of an arm, and leaves its edges", () => {
    const skin = Float32Array.from({ length: w * h }, (_, i) => (Math.abs((i % w) - 80) < 18 && i / w > 10 && i / w < 170 ? 1 : 0));
    const lg = Float32Array.from({ length: w * h }, (_, i) => -1.5 + 0.12 * Math.exp(-((((i % w) - 80) / 7) ** 2)));
    const g = shine({ lg, skin }, new Float32Array(w * h));
    const down = (x) => { let sum = 0; for (let y = 40; y < 140; y++) sum += g[y * w + x] / 100; return sum; }; // it's patchy, as skin is
    expect(down(80)).toBeGreaterThan(0.1);
    expect(down(80)).toBeGreaterThan(3 * down(67));
    expect(down(40)).toBe(0);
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

  it("takes most of the noise off, but never all of it, which looks like wax", () => {
    const [before, after] = [draw(1, 24), draw(1, 24)];
    crispen(after, w, h);
    expect(patch(after)).toBeLessThan(patch(before) * 0.55);
    expect(patch(after)).toBeGreaterThan(patch(before) * 0.2);
    // And the edge is still there, just as strong.
    expect(grey(after, 150, 90) - grey(after, 106, 90)).toBeGreaterThan(80);
  });

  it("cleans people harder the more they're to be lit up, as that brings up noise too", () => {
    const everyone = (more) => ({ row() {}, at(x, out) { out.set([1, 0, 0, more]); } });
    const [little, lots] = [draw(1, 40), draw(1, 40)];
    seed = 7;
    crispen(little, w, h, everyone(0));
    crispen(lots, w, h, everyone(2.5));
    expect(patch(lots)).toBeLessThan(patch(little));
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

describe("light on clothes", () => {
  // Cloth all over: `at(x, y)` is how bright a spot is, as light.
  const [w, h] = [200, 160];
  const from = (at) => {
    const Y = Float32Array.from({ length: w * h }, (_, i) => at(i % w, (i / w) | 0));
    return litFrom(new Float32Array(w * h).fill(1), { lin: [Y, Y, Y], Y, lg: Y.map(Math.log), w, h }).short;
  };
  it("finds how far into the shade a jumper goes", () => {
    const short = from((x) => 0.3 * Math.exp(-3 * Math.min(1, Math.max(0, (x - 40) / 50))));
    expect(short[80 * w + 10]).toBeGreaterThan(-0.3);
    expect(short[80 * w + 100]).toBeLessThan(-1.5);
  });
  it("knows a black jacket from a white shirt in the shade, whichever way round the edge it looks", () => {
    const short = from((x, y) => (Math.hypot(x - 100, y - 80) < 40 ? 0.9 : 0.02));
    for (const [x, y] of [[10, 80], [185, 20], [100, 150]]) expect(short[y * w + x]).toBeGreaterThan(-0.5);
  });
});

describe("the outline of people", () => {
  it("takes in the lit edge of an arm it was cut short by, but not a tan wall by somebody's hair", () => {
    const [w, h] = [200, 160];
    const n = w * h;
    const make = (kind) => {
      const at = (f) => Float32Array.from({ length: n }, (_, i) => f(i % w, (i / w) | 0));
      const arm = (x, y) => y > 60 && y < 110;
      const found = at((x, y) => (y > 63 && y < 110 ? 1 : 0)); // the real edge is 3 pixels further up
      const colour = [[0.36, 0.5], [0.2, 0.52], [0.12, 0.55]].map(([on, off]) => at((x, y) => (arm(x, y) ? on : off)));
      const none = () => new Float32Array(n);
      const maps = { m: found, hair: kind === "hair" ? found.slice() : none(), skin: kind === "skin" ? found.slice() : none(), rest: none(), head: none() };
      fitOutline(maps, { lin: colour, w, h });
      return maps.m[62 * w + 100];
    };
    expect(make("skin")).toBeGreaterThan(0.7);
    expect(make("hair")).toBeLessThan(0.1);
  });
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

  it("has real blacks, more contrast, and white cloth that isn't burnt out", () => {
    const L = (v) => asLab(printColour(v, v, v))[0];
    const plain = (v) => asLab([v, v, v])[0];
    expect(L(0)).toBeLessThan(1);
    expect(L(0.12)).toBeLessThan(plain(0.12) - 3);
    expect(L(0.65)).toBeGreaterThan(plain(0.65) + 3);
    expect(L(1)).toBeGreaterThan(90);
    expect(L(1) - L(0.9)).toBeGreaterThan(2);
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
    expect(chroma(asLab(printColour(0.6, 0.25, 0.28)))).toBeGreaterThan(chroma(asLab([0.6, 0.25, 0.28])) * 1.1);
    expect(chroma(asLab(printColour(0.35, 0.5, 0.7)))).toBeLessThan(chroma(asLab([0.35, 0.5, 0.7]))); // but not denim
    expect(chroma(asLab(printColour(0.5, 0.5, 0.5)))).toBeLessThan(5);
  });

  // A colour as light, `red` and `yellow` as skin's are measured: logs, next to how bright it is.
  const made = (y, red, yellow) => { const [r, b] = [y * Math.exp(red), y * Math.exp(yellow)]; return [r, (y - 0.2126 * r - 0.0722 * b) / 0.7152, b].map(toSrgb); };
  const parts = (rgb) => { const l = rgb.map(toLinear); const y = luma(...l); return { y, red: Math.log(l[0] / y), yellow: Math.log(l[2] / y) }; };
  const RICH = [[0.6, 0.84], [-0.65, -1.13]];

  it("makes usual skin as rich as the look has it, deeper in the shade and paler in the light", () => {
    const skin = (y, red = 0.6, yellow = -0.65) => parts(personColour(...made(y, red, yellow), RICH));
    const usual = skin(luminance(57));
    expect(usual.red).toBeCloseTo(0.84, 1);
    expect(usual.yellow).toBeCloseTo(-1.13, 1);
    expect(lightness(usual.y)).toBeCloseTo(57, -1);
    expect(skin(luminance(40)).yellow).toBeLessThan(usual.yellow - 0.05);
    expect(skin(luminance(82)).red).toBeLessThan(usual.red - 0.15);
    expect(skin(luminance(57), 0.72).red).toBeGreaterThan(usual.red + 0.05); // a flushed cheek stays flushed
    expect(Math.abs(skin(luminance(57), 0, 0).red)).toBeLessThan(0.02); // and a tooth white
  });

  it("makes fair hair golden and never pink, black hair the darkest brown, and leaves ginger ginger", () => {
    const hair = (kind, ...c) => parts(personColour(...made(...c), RICH, kind));
    const blonde = hair("golden", luminance(55), 0.35, -0.55);
    expect(blonde.yellow).toBeLessThan(-0.75);
    expect(blonde.red).toBeGreaterThan(0.35);
    expect(blonde.red).toBeLessThan(-blonde.yellow / 1.4);
    const black = hair("black", luminance(14), 0.04, -0.05);
    expect(black.red).toBeGreaterThan(0.1);
    expect(chroma(asLab(personColour(...made(luminance(14), 0.04, -0.05), RICH, "black")))).toBeLessThan(8);
    expect(hair("golden", luminance(45), 0.95, -1.6).red).toBeGreaterThan(0.8);
    expect(Math.abs(hair("black", luminance(50), 0.01, -0.01).yellow)).toBeLessThan(0.05); // or grey
  });

  it("stays a colour a screen can show", () => {
    for (const day of [0, 1]) for (const c of [[1.3, 0, 0], [0, 0, 1.3], [0, 1, 0], [1, 1, 0], [1.3, 1.3, 1.3], [0, 0, 0]]) {
      for (const v of [...printColour(...c, day), ...personColour(...c, RICH), ...personColour(...c, RICH, "golden")]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
    }
  });
});
