// Where the eyes, nose and mouth are on each face, so the flash can shine where
// it would: the forehead, the bridge and tip of the nose, cheekbones, chin.
// lib/outline.js has said which bits are face. In those, this looks for the one
// pattern every face has: two dark spots level with each other, a bright ridge
// between and below them, and a dark line under that. It's a sum, tried at each
// place, size and tilt; no model. For a face it isn't sure of (from the side, or
// in sunglasses) it goes by the shape of the skin, and says so.

import { blur, clamp, each, ease, highest, lowest, near, pick, rank } from "./filters";
import { clumps } from "./people";

// The pattern, in units of the distance between the eyes: across, then down,
// from the middle of them. `turned` is how far a spot moves when the head turns.
const DARK = [[-0.5, 0, 0, 1], [0.5, 0, 0, 1], [-0.24, 1.1, 0.75, 0.3], [0, 1.1, 0.8, 0.45], [0.24, 1.1, 0.75, 0.3], [-0.14, 0.7, 0.95, 0.22], [0.14, 0.7, 0.95, 0.22], [-0.52, -0.3, 0, 0.22], [0.52, -0.3, 0, 0.22]];
const BRIGHT = [[0, 0.12, 0.45, 0.6], [0, 0.4, 0.8, 0.5], [-0.62, 0.62, 0.3, 0.6], [0.62, 0.62, 0.3, 0.6], [0, -0.62, 0.35, 0.6], [0, 1.5, 0.6, 0.45], [-0.6, 1.1, 0.45, 0.35], [0.6, 1.1, 0.45, 0.35]];
// Where a face has to be, and where it has ended: a moustache and a beard make
// the same pattern lower down, but there's no neck in a face.
const ENDS = [[0, -1.35, 0.3, 0.6], [0, 2.35, 0.6, 1], [-0.45, 2.2, 0.6, 0.6], [0.45, 2.2, 0.6, 0.6]];
const sumOf = (spots) => spots.reduce((a, s) => a + s[3], 0);

/**
 * The faces in a photo: `{ x, y, d, turn, yaw, sure, seen }`, the point between
 * the eyes, how far apart they are, how the head's tilted (radians) and turned
 * (-1 to 1), how sure this is, 0 to 1, and whether eyes were found at all. `light` is the log of each pixel's
 * brightness, and `face` how much of it is a face.
 */
export function findFaces({ light, face }, w, h) {
  const k = Math.min(1, 256 / Math.max(w, h));
  const [tw, th] = [Math.max(4, Math.round(w * k)), Math.max(4, Math.round(h * k))];
  const label = new Int32Array(tw * th);
  const at = (x, y) => Math.min(h - 1, ((y + 0.5) / k) | 0) * w + Math.min(w - 1, ((x + 0.5) / k) | 0);
  const small = new Float32Array(tw * th);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) small[y * tw + x] = face[at(x, y)];
  const found = clumps((i) => small[i] > 0.5, tw, th, label);
  const faces = [];
  for (const c of found.slice(0, 14)) {
    const size = Math.sqrt(c.count / Math.PI) / k; // about half its width
    if (size < 9) continue;
    const [x0, y0, x1, y1] = [Math.max(0, Math.floor(c.x / k - size * 0.4)), Math.max(0, Math.floor(c.y / k - size * 0.4)), Math.min(w, Math.ceil((c.x + c.w) / k + size * 0.4)), Math.min(h, Math.ceil((c.y + c.h) / k + size * 0.4))];
    const [bw, bh] = [x1 - x0, y1 - y0];
    const n = bw * bh;
    const crop = (f) => { const o = new Float32Array(n); for (let y = 0; y < bh; y++) o.set(f.subarray((y0 + y) * w + x0, (y0 + y) * w + x1), y * bw); return o; };
    const [l, f] = [light, face].map(crop);
    // What's darker than the skin round it, by how much, whatever the light's like.
    const on = each(n, (i) => Math.max(f[i], 0.02));
    const fine = near(l, on, bw, bh, Math.max(0.6, size * 0.035));
    const r = Math.max(2, Math.round(size * 0.2));
    const wide = lowest(highest(fine, bw, bh, r), bw, bh, r);
    const spots = blur(each(n, (i) => Math.min(1.2, Math.max(0, wide[i] - fine[i])) * clamp(f[i] * 1.5)), bw, bh, size * 0.06);
    const most = Math.max(rank(pick(spots, (i) => f[i] > 0.5), 0.97), 0.12); // (fainter than that is only noise)
    // The middle of the skin is about where the nose is, so eyes are a bit above it.
    let [cx, cy, all] = [0, 0, 1e-6];
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const v = f[y * bw + x] > 0.5 ? 1 : 0; cx += v * x; cy += v * y; all += v; }
    cx /= all;
    cy /= all;
    const read = (m, x, y) => { const [u, v] = [Math.round(x), Math.round(y)]; return u < 0 || v < 0 || u >= bw || v >= bh ? 0 : m[v * bw + u]; };
    const score = (x, y, d, turn, yaw) => {
      const [cos, sin] = [Math.cos(turn) * d, Math.sin(turn) * d];
      let [dark, bright, there] = [0, 0, 0];
      const spot = ([u, v, t]) => { const a = u * (1 - 0.18 * Math.abs(yaw)) + t * yaw * 0.42; return [x + a * cos - v * sin, y + a * sin + v * cos]; };
      let least = 9;
      for (let i = 0; i < DARK.length; i++) { const [p, q] = spot(DARK[i]); const v = Math.min(1.25, read(spots, p, q) / most); dark += v * DARK[i][3]; if (i < 2) least = Math.min(least, v); }
      for (const b of BRIGHT) { const [p, q] = spot(b); bright += Math.min(1.25, read(spots, p, q) / most) * b[3]; there += (read(f, p, q) > 0.5 ? 1 : 0) * b[3]; }
      let past = 0;
      for (const e of ENDS) { const [p, q] = spot(e); past += (read(f, p, q) > 0.5 ? 1 : 0) * e[3]; }
      const [right, down] = [((cx - x) * cos + (cy - y) * sin) / (d * d), ((cy - y) * cos - (cx - x) * sin) / (d * d)];
      const off = 0.6 * Math.max(0, Math.abs(down - 0.5) - 0.3) + 0.3 * Math.max(0, Math.abs(right) - 0.45);
      return dark / sumOf(DARK) + 0.5 * least - 0.9 * (bright / sumOf(BRIGHT)) + 0.9 * (there / sumOf(BRIGHT)) - 0.35 * (past / sumOf(ENDS)) - 0.12 * Math.abs(turn) - 0.05 * Math.abs(yaw) - off;
    };
    // Tried roughly everywhere first, then more finely from the best few places.
    const step = Math.max(1, size / 7);
    const tries = [];
    for (let y = 0; y < bh; y += step) for (let x = 0; x < bw; x += step) {
      if (read(f, x, y) < 0.3) continue;
      let here = { score: -9 };
      for (const d of [0.65, 0.8, 0.98]) for (let t = -3; t <= 3; t++) for (const yaw of [-0.6, 0, 0.6]) { const v = score(x, y, d * size, t * 0.23, yaw); if (v > here.score) here = { x, y, d: d * size, turn: t * 0.23, yaw, score: v }; }
      tries.push(here);
    }
    let best = { x: cx, y: cy, d: size, turn: 0, yaw: 0, score: -9 };
    for (let go of tries.sort((p, q) => q.score - p.score).slice(0, 14)) {
      for (let pass = 0, by = 1.2; pass < 4; pass++, by /= 2) {
        const c0 = go;
        for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const dd of [-1, 0, 1]) for (const dt of [-1, 0, 1]) for (const dw of [-1, 0, 1]) {
          const next = { x: c0.x + (dx * step * by) / 2, y: c0.y + (dy * step * by) / 2, d: c0.d * (1 + 0.08 * dd * by), turn: c0.turn + 0.1 * dt * by, yaw: clamp(c0.yaw + 0.25 * dw * by, -1, 1) };
          next.score = score(next.x, next.y, next.d, next.turn, next.yaw);
          if (next.score > go.score) go = next;
        }
      }
      if (go.score > best.score) best = go;
    }
    const sure = ease(1.6, 1.85, best.score) * (1 - ease(0.6, 0.75, Math.abs(best.turn)));
    if (sure > 0.3) faces.push({ x: best.x + x0, y: best.y + y0, d: best.d, turn: best.turn, yaw: best.yaw, score: best.score, sure, seen: true, size });
    else {
      // Sunglasses, or from the side: go by the shape of the skin alone, and less.
      const [wide, tall] = [Math.min(c.w, c.h) / Math.max(c.w, c.h), c.count / (c.w * c.h)];
      // Faces are longer than they're wide, which says how it's tilted.
      let [xx, yy, xy] = [0, 0, 0];
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (f[y * bw + x] > 0.5) { xx += (x - cx) ** 2; yy += (y - cy) ** 2; xy += (x - cx) * (y - cy); }
      const longer = Math.hypot(xx - yy, 2 * xy) / (xx + yy + 1e-6);
      const turn = clamp(-0.5 * Math.atan2(2 * xy, yy - xx), -0.6, 0.6) * ease(0.08, 0.25, longer);
      faces.push({ x: cx + x0 + size * 0.4 * Math.sin(turn), y: cy + y0 - size * 0.4 * Math.cos(turn), d: size * 0.85, turn, yaw: 0, score: best.score, sure: 0.55 * ease(0.45, 0.65, wide) * ease(0.5, 0.65, tall), seen: false, size });
    }
  }
  return faces;
}
