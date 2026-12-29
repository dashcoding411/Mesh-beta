// Puts the looks lib/people.js took at a photo together into maps of it: how
// much of each pixel is hair, skin, or anything else on a person. Each is
// settled along the photo's own edges, so they follow every curl and collar.

import { blur, clamp, ease, enlarge, guidedByColour, shrink } from "./filters";
import { SIZE, clumps } from "./people";

/** The maps' long side. The flash follows the photo's own edges from there. */
export const FIELD = 768;

export const fieldSize = (width, height) => {
  const s = Math.min(1, FIELD / Math.max(width, height));
  return { w: Math.max(8, Math.round(width * s)), h: Math.max(8, Math.round(height * s)) };
};

/**
 * `{ hair, skin, rest, head, held }`, each 0 to 1 over a w x h copy of the
 * photo: `rest` is clothes, hats, glasses, a phone in the hand, and `held` how
 * much of that isn't clothes; `head` is faces and hair before they're settled,
 * for where the heads are. `rgb` is that copy, three Float32Arrays, 0 to 1.
 */
export function trace({ width, height, looks }, rgb, w, h) {
  const n = w * h;
  const [sx, sy] = [width / w, height / h];
  const maps = [0, 1, 2, 3, 4].map(() => new Float32Array(n));
  const close = maps.map(() => new Float32Array(n));
  const weight = new Float32Array(n);
  const reach = new Float32Array(n);
  looks.forEach(({ box, mask, head }, l) => {
    const k = SIZE / box.side;
    const x0 = Math.max(0, Math.floor(box.x / sx));
    const x1 = Math.min(w, Math.ceil((box.x + box.side) / sx));
    const y0 = Math.max(0, Math.floor(box.y / sy));
    const y1 = Math.min(h, Math.ceil((box.y + box.side) / sy));
    for (let y = y0; y < y1; y++) {
      const v = ((y + 0.5) * sy - box.y) * k;
      const fy = clamp(v - 0.5, 0, SIZE - 1.001);
      const inY = Math.min(v, SIZE - v) / SIZE;
      if (inY < 0) continue;
      const ty = fy - (fy | 0);
      for (let x = x0; x < x1; x++) {
        const u = ((x + 0.5) * sx - box.x) * k;
        const inX = Math.min(u, SIZE - u) / SIZE;
        if (inX < 0) continue;
        // A closer look counts for more, but not at its own edges, where it
        // can't see what a thing is part of. Between two heads, each one's own
        // look counts most.
        const mix = l === 0 ? 1 : ease(0.03, 0.2, inX) * ease(0.03, 0.2, inY);
        if (mix <= 0) continue;
        const fx = clamp(u - 0.5, 0, SIZE - 1.001);
        const tx = fx - (fx | 0);
        const at = ((fy | 0) * SIZE + (fx | 0)) * 5;
        const w0 = ((1 - tx) * (1 - ty)) / 255;
        const w1 = (tx * (1 - ty)) / 255;
        const w2 = ((1 - tx) * ty) / 255;
        const w3 = (tx * ty) / 255;
        const i = y * w + x;
        const own = head ? mix / (0.02 + (u / SIZE - 0.5) ** 2 + (v / SIZE - 0.5) ** 2) ** 3 : 0;
        for (let c = 0; c < 5; c++) {
          const q = mask[at + c] * w0 + mask[at + 5 + c] * w1 + mask[at + SIZE * 5 + c] * w2 + mask[at + SIZE * 5 + 5 + c] * w3;
          if (head) close[c][i] += q * own;
          else maps[c][i] += (q - maps[c][i]) * mix;
        }
        if (head) { weight[i] += own; if (mix > reach[i]) reach[i] = mix; }
      }
    }
  });

  // Mostly one thing is that thing: hair that might just be skin is hair.
  const crisp = (v) => { const c = clamp(v); return c * c * Math.sqrt(c); };
  const [hair, body, face, clothes, other] = maps;
  const head = new Float32Array(n);
  const held = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (weight[i] > 0) for (let c = 0; c < 5; c++) maps[c][i] += (close[c][i] / weight[i] - maps[c][i]) * reach[i];
    let sum = crisp(1 - hair[i] - body[i] - face[i] - clothes[i] - other[i]) + 1e-6;
    for (const m of maps) { m[i] = crisp(m[i]); sum += m[i]; }
    for (const m of maps) m[i] /= sum;
    head[i] = hair[i] + face[i];
    body[i] += face[i];
    held[i] = other[i] / (other[i] + clothes[i] + 0.05);
    clothes[i] += other[i];
  }
  const settled = guidedByColour(rgb, [hair, body, clothes], w, h, Math.max(2, Math.round(Math.max(w, h) / 220)), 0.0008);

  // A few cells on their own are a mistake (a sign, a cushion), not a person,
  // and so is a good few with no skin or hair to them.
  const f = Math.min(1, 192 / Math.max(w, h));
  const [tw, th] = [Math.max(4, Math.round(w * f)), Math.max(4, Math.round(h * f))];
  const all = new Float32Array(n);
  for (let i = 0; i < n; i++) all[i] = clamp(settled[0][i] + settled[1][i] + settled[2][i]);
  const small = shrink(all, w, h, tw, th);
  const label = new Int32Array(tw * th);
  const found = clumps((i) => small[i] > 0.4, tw, th, label);
  const biggest = found[0]?.count || 0;
  const alive = new Float32Array(found.length + 1);
  const flesh = shrink(settled[0].map((v, i) => v + settled[1][i]), w, h, tw, th);
  for (let i = 0; i < label.length; i++) alive[label[i]] += flesh[i];
  const real = new Set(found.filter((c) => c.count >= Math.max(tw * th * 0.0006, biggest * 0.02) && (c.count > biggest * 0.3 || alive[c.id] > c.count * 0.04)).map((c) => c.id));
  if (real.size < found.length) {
    // Everything but the strays, and the cells right round them.
    const keep = new Float32Array(tw * th);
    for (let i = 0; i < keep.length; i++) keep[i] = label[i] && !real.has(label[i]) ? 0 : 1;
    const wide = new Float32Array(keep);
    for (let y = 1; y < th - 1; y++) for (let x = 1; x < tw - 1; x++) {
      const i = y * tw + x;
      if (!label[i] && (!keep[i - 1] || !keep[i + 1] || !keep[i - tw] || !keep[i + tw])) wide[i] = 0;
    }
    const soft = enlarge(wide, tw, th, w, h);
    for (const m of [...settled, head]) for (let i = 0; i < n; i++) m[i] *= soft[i];
  }
  // And a small hole in the middle of someone (a lanyard card, a dark fold) is
  // still them, unless it's plainly what's behind them.
  const hole = new Int32Array(tw * th);
  const holes = clumps((i) => small[i] <= 0.4, tw, th, hole);
  const inside = holes.filter((c) => c.x > 0 && c.y > 0 && c.x + c.w < tw && c.y + c.h < th);
  const fill = new Set();
  for (const c of inside) {
    let sum = 0;
    for (let y = c.y; y < c.y + c.h; y++) for (let x = c.x; x < c.x + c.w; x++) if (hole[y * tw + x] === c.id) sum += small[y * tw + x];
    if (c.count < biggest * (sum / c.count > 0.12 ? 0.02 : 0.0035)) fill.add(c.id);
  }
  if (fill.size) {
    const patch = new Float32Array(tw * th);
    for (let i = 0; i < patch.length; i++) patch[i] = fill.has(hole[i]) ? 1 : 0;
    const soft = enlarge(blur(patch, tw, th, 0.8), tw, th, w, h);
    for (let i = 0; i < n; i++) if (soft[i] > 0.01) settled[2][i] = Math.max(settled[2][i], Math.min(1 - settled[0][i] - settled[1][i], soft[i] * 1.6));
  }
  return { hair: settled[0], skin: settled[1], rest: settled[2], head, held: blur(held, w, h, 1) };
}
