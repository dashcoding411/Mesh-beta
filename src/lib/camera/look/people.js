// Finds who's in a Rolls photo, on the phone, so the flash knows what to
// light (flash.js). One small model traces the outline of people, and
// which of it is hair, skin or clothes. That's all it does: it doesn't draw,
// change or judge anything, every pixel of the photo still comes from the
// camera, and the photo never leaves the phone for it.
//
// It only sees 256 x 256 pixels at a time, so it looks more than once: at the
// whole photo, then closer at anyone small in it, then at each head, where
// loose hair needs the detail. outline.js puts the looks together.
//
// The model is Google's MediaPipe Selfie Multiclass Segmentation (Apache 2.0),
// 4 MB, run by the TensorFlow.js Mesh already uses to check photos, and kept
// by the browser after the first time.

import { makeCanvas } from "../frame";
import { blur, clamp } from "./filters";

export const SIZE = 256;
/** What each look tells apart, in this order; what's left over is the background. */
export const KINDS = ["hair", "body", "face", "clothes", "other"];
const MOST_BODIES = 3;
const MOST_HEADS = 5;
const MOST_LOOKS = 11;

/** Weights packed as 8-bit numbers with a scale for each channel, back to what TensorFlow.js reads. */
export function unpack(specs, buffer) {
  const count = (shape) => shape.reduce((a, b) => a * b, 1);
  const weightData = new ArrayBuffer(specs.reduce((sum, w) => sum + count(w.shape) * 4, 0));
  let at = 0;
  const weightSpecs = specs.map((w) => {
    const n = count(w.shape);
    if (w.scales === undefined) {
      new Uint8Array(weightData, at, n * 4).set(new Uint8Array(buffer, w.at, n * 4));
    } else {
      const out = new Float32Array(weightData, at, n);
      const channels = w.shape[w.axis];
      const scale = new Float32Array(buffer, w.scales, channels);
      const packed = new Int8Array(buffer, w.at, n);
      const inner = count(w.shape.slice(w.axis + 1));
      for (let i = 0; i < n; i++) out[i] = packed[i] * scale[((i / inner) | 0) % channels];
    }
    at += n * 4;
    return { name: w.name, shape: w.shape, dtype: w.dtype };
  });
  return { weightSpecs, weightData };
}

/**
 * Loads the model from `{ json, bin }`, the addresses of its two files, and has
 * it look at nothing: its first look is slow, as the graphics chip gets each
 * step ready. That's done a few steps at a time with a `pause` between, as on an
 * iPhone it's done on the page.
 */
export async function loadFinder(tf, { json, bin }, pause = async () => {}) {
  const get = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(`The people finder didn't download (${r.status}).`); return r; });
  const [spec, buffer] = await Promise.all([get(json).then((r) => r.json()), get(bin).then((r) => r.arrayBuffer())]);
  const model = await tf.loadGraphModel(tf.io.fromMemory({ modelTopology: spec.modelTopology, ...unpack(spec.packed, buffer) }));
  const steps = spec.modelTopology.node.filter(({ op }) => op !== "Const" && op !== "Placeholder").map(({ name }) => name);
  for (let k = 1; k <= 8; k++) {
    await pause();
    const upTo = tf.tidy(() => model.execute(tf.zeros([1, SIZE, SIZE, 3]), steps[Math.round((steps.length * k) / 8) - 1]));
    await upTo.data();
    upTo.dispose();
  }
  return { tf, model };
}

/** Whether these are a real answer: for each pixel, how likely each kind is, which add up to one. */
export function isAnswer(p) {
  for (let i = 0; i < SIZE * SIZE; i += 331) {
    let sum = 0;
    for (let k = 0; k < 6; k++) sum += p[i * 6 + k];
    if (!(Math.abs(sum - 1) < 0.05)) return false;
  }
  return true;
}

/**
 * A small copy of a square of the photo for the model to look at. The square
 * may reach past the photo's edges, which come out black. `even` evens out its
 * light: dark corners open up and lamps are held back, so an arm that's deep in
 * shade, or black hair at night, is still seen.
 */
export function peek(source, box, even = false, size = SIZE) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingQuality = "high";
  const k = size / box.side;
  ctx.setTransform(k, 0, 0, k, -box.x * k, -box.y * k);
  ctx.drawImage(source, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (even) {
    const img = ctx.getImageData(0, 0, size, size);
    evenOut(img.data, size);
    ctx.putImageData(img, 0, 0);
  }
  return c;
}

/** Evens out the light in the RGBA pixels of a `size` x `size` picture, in place, and opens up its shadows. */
export function evenOut(p, size) {
  const light = new Float32Array(size * size);
  for (let i = 0, j = 0; i < light.length; i++, j += 4) light[i] = (0.299 * p[j] + 0.587 * p[j + 1] + 0.114 * p[j + 2]) / 255;
  const about = blur(light, size, size, size * 0.08);
  for (let i = 0, j = 0; i < light.length; i++, j += 4) {
    const k = clamp((0.42 / (about[i] + 0.02)) ** 0.85, 0.55, 5);
    for (let c = 0; c < 3; c++) p[j + c] = 255 * clamp((p[j + c] * k) / 255) ** 0.4;
  }
}

/** Whether what's in `box` is mostly dark. */
export function isDark(source, box) {
  const S = 48;
  const p = peek(source, box, false, S).getContext("2d").getImageData(0, 0, S, S).data;
  const light = [];
  for (let i = 0; i < p.length; i += 4) light.push(0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]);
  light.sort((a, b) => a - b);
  return light[light.length >> 1] / 255 < 0.36;
}

/** Puts one or two looks at the same square together, believing whichever sees someone more: 0 to 255 for each kind. */
export function settle(looks) {
  const out = new Uint8Array(SIZE * SIZE * 5);
  for (let i = 0; i < SIZE * SIZE; i++) {
    let all = 0;
    const trust = looks.map((p) => { const t = (1 - p[i * 6]) ** 2 + 0.02; all += t; return t; });
    for (let k = 0; k < 5; k++) {
      let sum = 0;
      for (let j = 0; j < looks.length; j++) sum += looks[j][i * 6 + 1 + k] * trust[j];
      out[i * 5 + k] = Math.round((255 * sum) / all);
    }
  }
  return out;
}

/** Looks at a square of `source` with the model, and again with its light evened out if it's dark: `see` for `findPeople`. */
export function looker({ tf, model }, source) {
  const ask = async (canvas) => {
    const out = tf.tidy(() => tf.softmax(model.execute(tf.browser.fromPixels(canvas).toFloat().div(255).expandDims(0), "output")));
    const data = await out.data();
    out.dispose();
    // (A phone can take the graphics chip away. Then the answer's nothing, which isn't the same as nobody.)
    if (!isAnswer(data)) throw new Error("The people finder gave no answer.");
    return data;
  };
  return async (box) => {
    const looks = [await ask(peek(source, box))];
    if (isDark(source, box)) looks.push(await ask(peek(source, box, true)));
    return settle(looks);
  };
}

/**
 * Clumps of cells `on` says yes to, biggest first: each a box (in cells), how
 * many cells, and the `id` its cells get in `label`, if one is given.
 */
export function clumps(on, w, h, label = null) {
  const seen = new Uint8Array(w * h);
  const out = [];
  const stack = [];
  for (let from = 0; from < seen.length; from++) {
    if (seen[from] || !on(from)) continue;
    seen[from] = 1;
    stack.push(from);
    let count = 0;
    let [x0, y0, x1, y1] = [w, h, 0, 0];
    const id = out.length + 1;
    while (stack.length) {
      const i = stack.pop();
      if (label) label[i] = id;
      const x = i % w;
      const y = (i - x) / w;
      count++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && !seen[i - 1] && on(i - 1)) { seen[i - 1] = 1; stack.push(i - 1); }
      if (x < w - 1 && !seen[i + 1] && on(i + 1)) { seen[i + 1] = 1; stack.push(i + 1); }
      if (y > 0 && !seen[i - w] && on(i - w)) { seen[i - w] = 1; stack.push(i - w); }
      if (y < h - 1 && !seen[i + w] && on(i + w)) { seen[i + w] = 1; stack.push(i + w); }
    }
    out.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, count, id });
  }
  return out.sort((a, b) => b.count - a.count);
}

const square = (cx, cy, side) => ({ x: cx - side / 2, y: cy - side / 2, side });
const somebody = (m) => (i) => m[i * 5] + m[i * 5 + 1] + m[i * 5 + 2] + m[i * 5 + 3] + m[i * 5 + 4] > 115;
const only = (m, k) => (i) => m[i * 5 + k] > 128;

// The people in one look, as boxes in the photo, biggest first.
function bodies({ box, mask }) {
  const cell = box.side / SIZE;
  const found = clumps(somebody(mask), SIZE, SIZE);
  const most = found[0]?.count || 0;
  return found
    .filter((c) => c.count > 40 && c.count > most * 0.08)
    .slice(0, MOST_BODIES)
    .map((c) => ({ x: box.x + (c.x + c.w / 2) * cell, top: box.y + c.y * cell, w: c.w * cell, h: c.h * cell }));
}

/** Where to look closer for whole people: round anyone who's small in the whole photo. */
export const bodyBoxes = (look) => bodies(look)
  .filter((b) => Math.max(b.w, b.h) < look.box.side * 0.6)
  .map((b) => square(b.x, b.top + b.h / 2, Math.max(Math.max(b.w, b.h) * 1.4, look.box.side * 0.16)));

/** And closer again at the top half of someone standing: a whole body in one look is all legs and little head. */
export function chestBox(look) {
  const [b] = bodies(look);
  return b && b.h > b.w * 1.4 && b.h > look.box.side * 0.4 ? square(b.x, b.top + b.h * 0.2, b.h * 0.88) : null;
}

/**
 * Where to look closer still, by the heads: each at up to three distances. With
 * its shoulders and chest, as the finder needs a head in view to know a body when
 * it sees one; then the head by itself; and, for a face that fills the photo,
 * closer again, where it can see single curls. Heads go by the face, or the hair
 * when they're turned away.
 */
export function headBoxes(looks) {
  const heads = [];
  const whole = looks[0].box.side;
  // The closest looks first: their idea of a head is the best one.
  for (const { box, mask } of [...looks].sort((a, b) => a.box.side - b.box.side)) {
    const cell = box.side / SIZE;
    const faces = clumps(only(mask, 2), SIZE, SIZE).filter((c) => c.count > 30);
    const hair = clumps(only(mask, 0), SIZE, SIZE).filter((c) => c.count > 60 && !faces.some((f) => f.x < c.x + c.w + 3 && f.x + f.w > c.x - 3 && f.y < c.y + c.h + 3 && f.y + f.h > c.y - 3));
    for (const c of [...faces.map((f) => ({ ...f, face: true })), ...hair]) {
      const wide = c.face ? Math.max(c.w, c.h * 0.7) : Math.min(c.w, c.h);
      const cx = box.x + (c.x + c.w / 2) * cell;
      const cy = box.y + (c.y + (c.face ? c.h * 0.4 : wide * 0.6)) * cell;
      const side = wide * cell * 3.2;
      if (heads.some((o) => Math.hypot(o.cx - cx, o.cy - cy) < Math.max(o.side, side) * 0.25)) continue;
      heads.push({ cx, cy, side, face: c.face });
    }
  }
  const big = Math.max(0, ...heads.map((o) => o.side));
  const out = [];
  const add = (cx, cy, side, head) => {
    if (side > whole * 0.86 || side < whole * 0.08) return;
    // One that sees nearly the same as another wouldn't tell us more.
    if (out.some((o) => Math.abs(Math.log(o.side / side)) < 0.2 && Math.hypot(o.x + o.side / 2 - cx, o.y + o.side / 2 - cy) < side * 0.14)) return;
    out.push({ ...square(cx, cy, side), head });
  };
  const kept = heads.filter((o) => o.side > big * 0.3 && o.side > whole * 0.08).sort((a, b) => b.side - a.side).slice(0, MOST_HEADS);
  for (const o of kept) if (!o.face) add(o.cx, o.cy + o.side * 1.1, o.side * 3.4, false);
  for (const o of kept) add(o.cx, o.cy + o.side * 0.5, o.side * 2.1, false);
  // (The back of a small head, any closer, could be anything.)
  for (const o of kept) if (o.face || o.side > whole * 0.2) add(o.cx, o.cy, o.side, true);
  for (const o of kept) if (o.face) add(o.cx, o.cy, o.side * 0.58, true);
  return out.filter((o) => !(o.head && o.side < whole * 0.2 && o.side < big * 0.5)).slice(0, MOST_LOOKS);
}

/**
 * Whether a closer look makes sense beside the ones before it. Too close, a
 * patch of skin or shirt is just a colour, and the model says nobody's there.
 */
export function agrees({ box, mask }, looks) {
  const at = (l, x, y) => {
    const u = ((x - l.box.x) / l.box.side) * SIZE;
    const v = ((y - l.box.y) / l.box.side) * SIZE;
    if (u < 0 || v < 0 || u >= SIZE || v >= SIZE) return 0;
    const i = ((v | 0) * SIZE + (u | 0)) * 5;
    return l.mask[i] + l.mask[i + 1] + l.mask[i + 2] + l.mask[i + 3] + l.mask[i + 4];
  };
  let sure = 0;
  let kept = 0;
  for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) {
    const x = box.x + box.side * (0.1 + (0.8 * (i + 0.5)) / 32);
    const y = box.y + box.side * (0.1 + (0.8 * (j + 0.5)) / 32);
    if (Math.max(...looks.map((l) => at(l, x, y))) < 215) continue;
    sure++;
    if (at({ box, mask }, x, y) > 100) kept++;
  }
  return sure < 8 || kept / sure > 0.68;
}

/**
 * Everything the model has to say about a `width` x `height` photo, for
 * `trace` in outline.js: looks of { box, head, mask }. `see` looks at one
 * square of it. Null when nobody's there.
 */
export async function findPeople(see, width, height) {
  const look = async (box, head = false) => {
    const mask = await see(box);
    // Nobody's in the black beyond the photo's edges.
    const cell = box.side / SIZE;
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const [px, py] = [box.x + (x + 0.5) * cell, box.y + (y + 0.5) * cell];
      if (px < 0 || py < 0 || px > width || py > height) mask.fill(0, (y * SIZE + x) * 5, (y * SIZE + x) * 5 + 5);
    }
    return { box, head, mask };
  };
  const looks = [await look(square(width / 2, height / 2, Math.max(width, height)))];
  if (!(clumps(somebody(looks[0].mask), SIZE, SIZE)[0]?.count > 30)) return null;
  const closer = async (box, head) => {
    const l = await look(box, head);
    if (!agrees(l, looks)) return null;
    looks.push(l);
    return l;
  };
  for (const box of bodyBoxes(looks[0])) {
    const l = await closer(box, false);
    const chest = l && chestBox(l);
    if (chest) await closer(chest, false);
  }
  for (const { head, ...box } of headBoxes(looks)) await closer(box, head);
  return { width, height, looks };
}
