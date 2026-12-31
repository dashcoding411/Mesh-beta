// Puts the looks people.js took at a photo together into maps of it: how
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

// How likely each pixel is one thing and not another, by its colour alone: is it
// more like what's surely `on` within a little way, or what's surely `off`? Counted
// in tiles, as a shirt that's one colour here may be another over there. Gives how
// like `on` it is, 0 to 1, and how much that's worth.
const [LIGHTS, HUES, TILE] = [14, 11, 0.05];
function byColour(on, off, keys, ask, w, h) {
  const step = Math.max(8, Math.round(Math.max(w, h) * TILE));
  const [nx, ny] = [Math.ceil(w / step) + 1, Math.ceil(h / step) + 1];
  const bins = LIGHTS * HUES * HUES;
  const counts = [0, 1].map(() => new Float32Array(nx * ny * bins));
  const all = [0, 1].map(() => new Float32Array(nx * ny).fill(1));
  for (let i = 0; i < keys.length; i++) {
    const kind = on[i] ? 0 : off[i] ? 1 : -1;
    if (kind < 0) continue;
    const [u, v] = [(i % w) / step, ((i / w) | 0) / step];
    for (let ty = Math.max(0, Math.ceil(v - 1.6)); ty <= Math.min(ny - 1, v + 1.6); ty++) for (let tx = Math.max(0, Math.ceil(u - 1.6)); tx <= Math.min(nx - 1, u + 1.6); tx++) {
      const much = (1.7 - Math.abs(u - tx)) * (1.7 - Math.abs(v - ty));
      const t = ty * nx + tx;
      counts[kind][t * bins + keys[i]] += much;
      all[kind][t] += much;
    }
  }
  // Colours much alike count for each other.
  const smooth = (f, from) => { for (const gap of [HUES * HUES, HUES, 1]) { const len = gap === HUES * HUES ? LIGHTS : HUES; for (let q = 0; q < bins; q++) { const at = Math.floor(q / gap) % len; if (at) continue; let last = f[from + q]; for (let k = 0, o = from + q; k < len; k++, o += gap) { const now = f[o]; const next = k < len - 1 ? f[o + gap] : now; f[o] = 0.25 * last + 0.5 * now + 0.25 * next; last = now; } } } };
  const need = new Uint8Array(nx * ny);
  for (const i of ask) { const t = (((i / w) | 0) / step | 0) * nx + (((i % w) / step) | 0); need[t] = need[t + 1] = need[t + nx] = need[t + nx + 1] = 1; }
  for (let t = 0; t < need.length; t++) if (need[t]) for (const f of counts) smooth(f, t * bins);
  const [is, worth] = [new Float32Array(keys.length).fill(0.5), new Float32Array(keys.length)];
  for (const i of ask) {
    const [u, v] = [(i % w) / step, ((i / w) | 0) / step];
    const [tx, ty] = [u | 0, v | 0];
    let [yes, no, known] = [0, 0, 0];
    for (let c = 0; c < 4; c++) {
      const t = (ty + (c >> 1)) * nx + tx + (c & 1);
      const much = (c & 1 ? u - tx : 1 - u + tx) * (c >> 1 ? v - ty : 1 - v + ty);
      yes += (much * counts[0][t * bins + keys[i]]) / all[0][t];
      no += (much * counts[1][t * bins + keys[i]]) / all[1][t];
      known += much * Math.min(1, Math.min(all[0][t], all[1][t]) / 150);
    }
    is[i] = (yes + 2e-5) / (yes + no + 4e-5);
    worth[i] = known * Math.abs(2 * is[i] - 1) ** 1.5;
  }
  return { is, worth };
}

// Puts an outline on the photo's own edges. What the looks say is only as fine as
// they could see, so near a boundary it's the photo that decides: every pixel there
// goes by its colour, and takes after its neighbours, but hardly across an edge (a
// random walker, Grady's, with the looks for a start). It's solved by going over
// the pixels, odd then even, until they settle. `sure` is how much each one is to
// be believed as it is, 0 to 1.
function snap(from, sure, { across, down, keys }, w, h, within = null) {
  const n = w * h;
  const open = [];
  for (let i = 0; i < n; i++) if (sure[i] < 0.97 && (!within || within[i] > 0.02)) open.push(i);
  if (!open.length) return Float32Array.from(from);
  const [on, off] = [0, 1].map((k) => Uint8Array.from(from, (v, i) => (sure[i] > 0.9 && (!within || within[i] > 0.8) && (k ? v < 0.05 : v > 0.95) ? 1 : 0)));
  const { is, worth } = byColour(on, off, keys, open, w, h);
  const [hold, to] = [new Float32Array(n), new Float32Array(n)];
  for (const i of open) {
    const [looks, colour] = [0.0008 + 0.5 * sure[i] ** 3, 0.05 * worth[i]];
    hold[i] = looks + colour;
    to[i] = looks * from[i] + colour * is[i];
  }
  const x = Float32Array.from(from);
  const turns = [0, 1].map((odd) => open.filter((i) => (((i % w) + ((i / w) | 0)) & 1) === odd));
  for (let pass = 0; pass < 64; pass++) {
    const push = pass < 4 ? 1 : 1.72;
    for (const turn of turns) for (let j = 0; j < turn.length; j++) {
      const i = turn[j];
      const col = i % w;
      let [top, all] = [to[i], hold[i]];
      if (col) { const k = across[i - 1]; top += k * x[i - 1]; all += k; }
      if (col < w - 1) { const k = across[i]; top += k * x[i + 1]; all += k; }
      if (i >= w) { const k = down[i - w]; top += k * x[i - w]; all += k; }
      if (i + w < n) { const k = down[i]; top += k * x[i + w]; all += k; }
      x[i] += push * (top / all - x[i]);
    }
  }
  return x.map((v) => clamp(v));
}

// A line without the whiskers where a wire or a crack in the paving led it astray.
const tidy = (m, w, h) => blur(m, w, h, 1.1).map((v) => ease(0.28, 0.72, v));

// All three outlines: the whole person first, then which of them is skin, and which hair.
function snapAll(maps, cells, [r, g, b], w, h) {
  const n = w * h;
  const like = (i, j) => {
    const [p, q, s, about] = [r[i] - r[j], g[i] - g[j], b[i] - b[j], 0.06 + 0.17 * (r[i] + g[i] + b[i] + r[j] + g[j] + b[j])];
    return Math.exp(-(p * p + q * q + s * s) / (about * about * 0.0055)) + 0.0012;
  };
  const [across, down] = [new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) { if (i % w < w - 1) across[i] = like(i, i + 1); if (i + w < n) down[i] = like(i, i + w); }
  const bin = (v, many) => clamp(Math.floor(v * many), 0, many - 1);
  const keys = Uint16Array.from(r, (_, i) => {
    const l = 0.3 * r[i] + 0.59 * g[i] + 0.11 * b[i];
    const about = l + 0.1;
    return (bin(l, LIGHTS) * HUES + bin(0.5 + (r[i] - g[i]) / about, HUES)) * HUES + bin(0.5 + (0.7 * (b[i] - g[i])) / about, HUES);
  });
  const photo = { across, down, keys };
  // A look can be out by about one of its own cells.
  const sureOf = (m) => {
    const near = [1, 2, 4].map((far) => blur(m, w, h, far).map((v) => 4 * v * (1 - v)));
    return m.map((_, i) => {
      const level = clamp(Math.log2(Math.max(cells[i], 0.8) * 1.15), 0, 2);
      const k = Math.min(1, level | 0);
      return 1 - ease(0.02, 0.3, near[k][i] + (near[k + 1][i] - near[k][i]) * (level - k));
    });
  };
  const [hair, skin, rest] = maps;
  const person = hair.map((v, i) => clamp(v + skin[i] + rest[i]));
  const all = tidy(snap(person, sureOf(person), photo, w, h), w, h);
  // What each bit of them is, carried a little past where they were thought to end.
  const seen = person.map((v) => v + 1e-3);
  const under = blur(seen, w, h, 3);
  const share = (m) => { const wide = blur(m, w, h, 3); return m.map((v, i) => { const own = ease(0.3, 0.8, person[i]); return clamp((v / seen[i]) * own + (wide[i] / under[i]) * (1 - own)); }); };
  const theirs = (m) => { const s = share(m); return snap(s, sureOf(s), photo, w, h, all); };
  const [bare, locks] = [theirs(skin), theirs(hair)];
  return [0, 1, 2].map((k) => all.map((v, i) => { const sum = Math.max(1, bare[i] + locks[i]); return v * (k === 0 ? locks[i] / sum : k === 1 ? bare[i] / sum : Math.max(0, 1 - (bare[i] + locks[i]) / sum)); }));
}

/**
 * `{ hair, skin, rest, head, face, held, nobody }`, each 0 to 1 over a w x h copy of the
 * photo: `rest` is clothes, hats, glasses, a phone in the hand, and `held` how
 * much of that isn't clothes; `head` is faces and hair before they're settled,
 * for where the heads are, `face` just the faces, and `nobody` how sure it is there's nobody there. `rgb` is that copy, three Float32Arrays, 0 to 1.
 */
export function trace({ width, height, looks }, rgb, w, h) {
  const n = w * h;
  const [sx, sy] = [width / w, height / h];
  // Every look has its say on every pixel it can see, as a log, so one that's sure
  // outweighs one that isn't. A closer look counts for more, but less towards its
  // own edges, where it can't see what a thing is part of.
  const says = Array.from({ length: 6 }, () => new Float32Array(n));
  const [weight, cells] = [new Float32Array(n), new Float32Array(n)];
  const whole = looks[0].box.side;
  looks.forEach(({ box, mask }, l) => {
    const k = SIZE / box.side;
    const cell = box.side / SIZE / sx;
    const closer = (whole / box.side) ** 0.9;
    const x0 = Math.max(0, Math.floor(box.x / sx));
    const x1 = Math.min(w, Math.ceil((box.x + box.side) / sx));
    const y0 = Math.max(0, Math.floor(box.y / sy));
    const y1 = Math.min(h, Math.ceil((box.y + box.side) / sy));
    const q = new Float32Array(6);
    for (let y = y0; y < y1; y++) {
      const v = ((y + 0.5) * sy - box.y) * k;
      const inY = Math.min(v, SIZE - v) / SIZE;
      if (inY < 0) continue;
      const fy = clamp(v - 0.5, 0, SIZE - 1.001);
      const ty = fy - (fy | 0);
      for (let x = x0; x < x1; x++) {
        const u = ((x + 0.5) * sx - box.x) * k;
        const inX = Math.min(u, SIZE - u) / SIZE;
        if (inX < 0) continue;
        const mix = l === 0 ? 1 : ease(0.02, 0.16, inX) * ease(0.02, 0.16, inY);
        if (mix <= 0) continue;
        const fx = clamp(u - 0.5, 0, SIZE - 1.001);
        const tx = fx - (fx | 0);
        const at = ((fy | 0) * SIZE + (fx | 0)) * 5;
        const [w0, w1, w2, w3] = [((1 - tx) * (1 - ty)) / 255, (tx * (1 - ty)) / 255, ((1 - tx) * ty) / 255, (tx * ty) / 255];
        let rest = 1;
        for (let c = 0; c < 5; c++) { q[c] = mask[at + c] * w0 + mask[at + 5 + c] * w1 + mask[at + SIZE * 5 + c] * w2 + mask[at + SIZE * 5 + 5 + c] * w3; rest -= q[c]; }
        q[5] = Math.max(rest, 0);
        // How sure it is that there's somebody there, or nobody.
        const sure = Math.abs(2 * q[5] - 1);
        const own = mix * closer * (0.04 + sure ** 3);
        const i = y * w + x;
        for (let c = 0; c < 6; c++) says[c][i] += own * Math.log(q[c] + 0.006);
        weight[i] += own;
        cells[i] += own * cell;
      }
    }
  });
  const maps = says.slice(0, 5);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (const s of says) { s[i] = Math.exp(s[i] / (weight[i] + 1e-6)); sum += s[i]; }
    for (const s of says) s[i] /= sum;
    cells[i] /= weight[i] + 1e-6;
  }

  // Mostly one thing is that thing: hair that might just be skin is hair.
  const crisp = (v) => { const c = clamp(v); return c * c * Math.sqrt(c); };
  const [hair, body, face, clothes, other] = maps;
  const head = new Float32Array(n);
  const held = new Float32Array(n);
  const seenFace = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = crisp(says[5][i]) + 1e-6;
    for (const m of maps) { m[i] = crisp(m[i]); sum += m[i]; }
    for (const m of maps) m[i] /= sum;
    head[i] = hair[i] + face[i];
    seenFace[i] = face[i];
    body[i] += face[i];
    held[i] = other[i] / (other[i] + clothes[i] + 0.05);
    clothes[i] += other[i];
  }
  const loose = guidedByColour(rgb, [hair, body, clothes], w, h, Math.max(2, Math.round(Math.max(w, h) / 220)), 0.0008);
  const settled = snapAll([hair, body, clothes], cells, rgb, w, h);
  // Loose hair is thinner than a line can follow, so that goes by its colour.
  const strands = blur(hair, w, h, 2.5);
  const others = blur(body.map((v, i) => v + clothes[i]), w, h, 2.5);
  for (let i = 0; i < n; i++) {
    const wisp = ease(0.35, 0.75, strands[i] / (strands[i] + others[i] + 0.03)) * ease(0.02, 0.1, strands[i]);
    if (wisp > 0) for (let c = 0; c < 3; c++) settled[c][i] += (loose[c][i] - settled[c][i]) * wisp;
  }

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
  return { hair: settled[0], skin: settled[1], rest: settled[2], head, face: seenFace, held: blur(held, w, h, 1), nobody: says[5] };
}
