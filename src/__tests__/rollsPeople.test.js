import { describe, expect, it } from "vitest";
import { blur, guided, highest, lowest, near, rank, shrink, enlarge } from "@/lib/camera/look/filters";
import { SIZE, agrees, bodyBoxes, chestBox, clumps, evenOut, findPeople, headBoxes, settle, unpack } from "@/lib/camera/look/people";

const KIND = { hair: 0, body: 1, face: 2, clothes: 3, other: 4 };
// A look at `box` of a photo where `kindAt(x, y)` says what's what.
const lookAt = (box, kindAt) => {
  const mask = new Uint8Array(SIZE * SIZE * 5);
  for (let v = 0; v < SIZE; v++) for (let u = 0; u < SIZE; u++) {
    const kind = kindAt(box.x + ((u + 0.5) * box.side) / SIZE, box.y + ((v + 0.5) * box.side) / SIZE);
    if (kind) mask[(v * SIZE + u) * 5 + KIND[kind]] = 255;
  }
  return { box, head: false, mask };
};
// Someone standing with their feet at (x, y), `tall` pixels high.
const person = (cx, feet, tall) => (x, y) => {
  const [u, v] = [(x - cx) / tall, (feet - y) / tall];
  if ((u / 0.055) ** 2 + ((v - 0.91) / 0.07) ** 2 < 1) return "face";
  if ((u / 0.07) ** 2 + ((v - 0.94) / 0.06) ** 2 < 1) return "hair";
  if (Math.abs(u) < 0.13 && v > 0 && v < 0.85) return "clothes";
  return null;
};

describe("finding people in a photo", () => {
  it("unpacks 8-bit weights, one scale for each channel", () => {
    const buffer = new ArrayBuffer(24);
    new Float32Array(buffer, 0, 2).set([0.5, 2]);
    new Int8Array(buffer, 8, 4).set([1, -2, 3, -4]);
    new Float32Array(buffer, 12, 1).set([7.5]);
    const { weightSpecs, weightData } = unpack([
      { name: "a", shape: [2, 2], dtype: "float32", at: 8, scales: 0, axis: 0 },
      { name: "b", shape: [1], dtype: "float32", at: 12 },
    ], buffer);
    expect([...new Float32Array(weightData)]).toEqual([0.5, -1, 6, -8, 7.5]);
    expect(weightSpecs.map((w) => w.name)).toEqual(["a", "b"]);
  });

  it("believes whichever look at a dark photo saw someone", () => {
    const sees = new Float32Array(SIZE * SIZE * 6);
    const blind = new Float32Array(SIZE * SIZE * 6);
    for (let i = 0; i < SIZE * SIZE; i++) { sees[i * 6 + 1] = 0.95; sees[i * 6] = 0.05; blind[i * 6] = 1; }
    expect(settle([blind, sees])[0]).toBeGreaterThan(220);
    expect(settle([blind, blind])[0]).toBe(0);
  });

  it("evens out the light in a dark photo, so an arm in shade can be seen", () => {
    const size = 64;
    const px = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) px.set([...(x > 40 ? [240, 225, 190] : y > 40 ? [34, 24, 20] : [14, 13, 14]), 255], (y * size + x) * 4);
    const at = (x, y) => px[(y * size + x) * 4];
    const [arm, dark, lamp] = [at(12, 54), at(12, 20), at(58, 30)];
    evenOut(px, size);
    expect(at(12, 54)).toBeGreaterThan(arm * 2.5);
    expect(at(12, 54)).toBeGreaterThan(at(12, 20) * 1.1); // still not the same as what's behind it
    expect(at(12, 20)).toBeGreaterThan(dark);
    expect(at(58, 30)).toBeLessThan(lamp);
    expect(px[3]).toBe(255);
  });

  it("finds clumps, biggest first", () => {
    const on = new Set([0, 1, 2, 10, 33, 34, 43, 44, 45, 55]);
    const found = clumps((i) => on.has(i), 10, 6);
    expect(found.map((c) => c.count)).toEqual([6, 4]);
    expect(found[0]).toMatchObject({ x: 3, y: 3, w: 3, h: 3 });
  });

  it("looks closer at someone small, then at the top of them, then at their head", () => {
    const who = person(900, 1500, 700);
    const whole = lookAt({ x: -250, y: 0, side: 2000 }, who);
    const [body] = bodyBoxes(whole);
    expect(Math.abs(body.x + body.side / 2 - 900)).toBeLessThan(30);
    expect(body.side).toBeGreaterThan(700);
    const chest = chestBox(lookAt(body, who));
    expect(chest.y + chest.side).toBeLessThan(1500); // not the feet
    const boxes = headBoxes([whole, lookAt(chest, who)]);
    expect(boxes[0].head).toBe(false); // with their shoulders first, to know a head from a ball
    const head = boxes.find((b) => b.head);
    expect(Math.abs(head.x + head.side / 2 - 900)).toBeLessThan(40);
    expect(Math.abs(head.y + head.side / 2 - 870)).toBeLessThan(70);
    // Someone who fills the photo doesn't need it.
    expect(bodyBoxes(lookAt({ x: 0, y: 0, side: 1000 }, person(500, 1000, 900)))).toEqual([]);
  });

  it("drops a closer look that's too close to make sense of", () => {
    const who = person(500, 1000, 900);
    const whole = lookAt({ x: 0, y: 0, side: 1000 }, who);
    const shirt = { x: 440, y: 500, side: 120 };
    expect(agrees(lookAt(shirt, () => null), [whole])).toBe(false); // it says nobody's there
    expect(agrees(lookAt(shirt, who), [whole])).toBe(true);
  });

  it("puts it all together, and says when nobody's there", async () => {
    const who = person(600, 1500, 800);
    const boxes = [];
    const found = await findPeople(async (box) => { boxes.push(box); return lookAt(box, who).mask; }, 1200, 1600);
    expect(found).toMatchObject({ width: 1200, height: 1600 });
    expect(boxes[0]).toEqual({ x: -200, y: 0, side: 1600 });
    expect(found.looks.length).toBeGreaterThan(2);
    expect(found.looks.some((l) => l.head)).toBe(true);
    expect(await findPeople(async () => new Uint8Array(SIZE * SIZE * 5), 1200, 1600)).toBeNull();
  });
});

describe("the filters they're worked out with", () => {
  const w = 40;
  const h = 30;
  const noise = Float32Array.from({ length: w * h }, (_, i) => Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1);
  const total = (a) => a.reduce((x, y) => x + y, 0);

  it("blurs without changing how much there is, like a Gaussian", () => {
    const dot = new Float32Array(w * h);
    dot[15 * w + 20] = 1;
    for (const sigma of [1, 2.5]) {
      const out = blur(dot, w, h, sigma);
      expect(total(out)).toBeCloseTo(1, 3);
      expect(out[15 * w + 20]).toBeCloseTo(1 / (2 * Math.PI * sigma * sigma), sigma > 2 ? 2 : 1);
    }
    expect(Math.max(...blur(new Float32Array(w * h).fill(0.4), w, h, 9))).toBeCloseTo(0.4, 5);
  });

  it("finds the highest and lowest values near, exactly", () => {
    const [top, bottom] = [highest(noise, w, h, 3), lowest(noise, w, h, 3)];
    for (let i = 0; i < w * h; i += 7) {
      const [x, y] = [i % w, (i / w) | 0];
      let [most, least] = [-Infinity, Infinity];
      for (let j = 0; j < w * h; j++) {
        const [u, v] = [j % w, (j / w) | 0];
        if (Math.abs(u - x) <= 3 && Math.abs(v - y) <= 3) { most = Math.max(most, noise[j]); least = Math.min(least, noise[j]); }
      }
      expect(top[i]).toBeCloseTo(most, 6);
      expect(bottom[i]).toBeCloseTo(least, 6);
    }
  });

  it("averages only what it's told to, resizes evenly and ranks", () => {
    const left = Float32Array.from({ length: w * h }, (_, i) => (i % w < 20 ? 1 : 0));
    const values = Float32Array.from({ length: w * h }, (_, i) => (i % w < 20 ? 5 : 100));
    expect(near(values, left, w, h, 4)[15 * w + 22]).toBeCloseTo(5, 1);
    expect(total(shrink(noise, w, h, 10, 10)) / 100).toBeCloseTo(total(noise) / (w * h), 2);
    expect(enlarge(Float32Array.from([1, 1, 1, 1]), 2, 2, 5, 5)[12]).toBe(1);
    expect(rank(Float32Array.from([3, 1, 2]), 0.5)).toBe(2);
    expect(rank(new Float32Array(0), 0.5)).toBe(0);
  });

  it("settles a rough outline on the photo's own edge", () => {
    const photo = Float32Array.from({ length: w * h }, (_, i) => (i % w < 21 ? 0.2 : 0.8));
    const rough = Float32Array.from({ length: w * h }, (_, i) => Math.min(1, Math.max(0, (24 - (i % w)) / 6)));
    const [{ a, b }] = guided(photo, [rough], w, h, 5, 1e-4);
    const at = (x) => a[15 * w + x] * photo[15 * w + x] + b[15 * w + x];
    expect(at(20) - at(21)).toBeGreaterThan(0.4);
  });
});
