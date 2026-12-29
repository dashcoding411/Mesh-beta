// Small image filters for Rolls photos (lib/outline.js, lib/flash.js), on
// single-channel Float32Arrays. Plain arithmetic, and quick: each takes about
// the same time however wide it reaches.

export const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
/** 0 below `a`, 1 above `b`, a smooth step between. */
export const ease = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** The mean of each pixel's (2r + 1) square, counting only pixels inside the picture. */
export function boxMean(src, w, h, r, out = new Float32Array(src.length)) {
  if (r < 1) { out.set(src); return out; }
  const mid = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let sum = 0;
    let n = 0;
    for (let x = 0; x < Math.min(r, w); x++) { sum += src[o + x]; n++; }
    for (let x = 0; x < w; x++) {
      if (x + r < w) { sum += src[o + x + r]; n++; }
      if (x - r - 1 >= 0) { sum -= src[o + x - r - 1]; n--; }
      mid[o + x] = sum / n;
    }
  }
  // Down the columns a row at a time, which is much quicker on memory.
  const sums = new Float64Array(w);
  let n = 0;
  for (let y = 0; y < Math.min(r, h); y++) { const o = y * w; for (let x = 0; x < w; x++) sums[x] += mid[o + x]; n++; }
  for (let y = 0; y < h; y++) {
    if (y + r < h) { const o = (y + r) * w; for (let x = 0; x < w; x++) sums[x] += mid[o + x]; n++; }
    if (y - r - 1 >= 0) { const o = (y - r - 1) * w; for (let x = 0; x < w; x++) sums[x] -= mid[o + x]; n--; }
    const o = y * w;
    for (let x = 0; x < w; x++) out[o + x] = sums[x] / n;
  }
  return out;
}

// One box blur of any width (`r` whole pixels each side plus a fraction `f` of the next), edges held.
function box(src, w, h, r, f) {
  const k = 1 / (2 * r + 1 + 2 * f);
  const mid = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const [from, to] = [Math.min(w, r + 1), Math.max(0, w - r - 1)]; // between these, no edge to mind
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const last = row + w - 1;
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += src[i < 0 ? row : Math.min(last, row + i)];
    const edge = (x) => {
      const a = x - r - 1 < 0 ? row : row + x - r - 1;
      const b = x + r + 1 >= w ? last : row + x + r + 1;
      mid[row + x] = (sum + f * (src[a] + src[b])) * k;
      sum += src[b] - src[x - r < 0 ? row : row + x - r];
    };
    let x = 0;
    for (; x < from; x++) edge(x);
    for (let i = row + x, e = row + to; i < e; i++) {
      const b = src[i + r + 1];
      mid[i] = (sum + f * (src[i - r - 1] + b)) * k;
      sum += b - src[i - r];
    }
    for (x = Math.max(from, to); x < w; x++) edge(x);
  }
  const sum = new Float64Array(w);
  for (let i = -r; i <= r; i++) { const row = Math.max(0, Math.min(h - 1, i)) * w; for (let x = 0; x < w; x++) sum[x] += mid[row + x]; }
  for (let y = 0; y < h; y++) {
    const a = Math.max(0, y - r - 1) * w;
    const b = Math.min(h - 1, y + r + 1) * w;
    const c = Math.max(0, y - r) * w;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const v = mid[b + x];
      out[row + x] = (sum[x] + f * (mid[a + x] + v)) * k;
      sum[x] += v - mid[c + x];
    }
  }
  return out;
}

/** A copy at a smaller size, each pixel the average of what it covers. */
export function shrink(src, w, h, tw, th) {
  const out = new Float32Array(tw * th);
  const col = new Int32Array(w);
  const across = new Uint32Array(tw);
  for (let x = 0; x < w; x++) { col[x] = Math.min(tw - 1, ((x * tw) / w) | 0); across[col[x]]++; }
  const down = new Uint32Array(th);
  for (let y = 0; y < h; y++) {
    const ty = Math.min(th - 1, ((y * th) / h) | 0);
    down[ty]++;
    const row = ty * tw;
    const o = y * w;
    for (let x = 0; x < w; x++) out[row + col[x]] += src[o + x];
  }
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) out[y * tw + x] /= across[x] * down[y] || 1;
  return out;
}

/** A copy at a bigger size, smooth between the pixels. */
export function enlarge(src, w, h, tw, th) {
  const out = new Float32Array(tw * th);
  const col = new Int32Array(tw);
  const mix = new Float32Array(tw);
  for (let x = 0; x < tw; x++) { const u = clamp(((x + 0.5) * w) / tw - 0.5, 0, w - 1); col[x] = u | 0; mix[x] = u - (u | 0); }
  const line = new Float32Array(w + 1);
  for (let y = 0; y < th; y++) {
    const v = clamp(((y + 0.5) * h) / th - 0.5, 0, h - 1);
    const a = (v | 0) * w;
    const b = Math.min(h - 1, (v | 0) + 1) * w;
    const ty = v - (v | 0);
    for (let x = 0; x < w; x++) line[x] = src[a + x] + (src[b + x] - src[a + x]) * ty;
    line[w] = line[w - 1];
    const o = y * tw;
    for (let x = 0; x < tw; x++) { const c = col[x]; out[o + x] = line[c] + (line[c + 1] - line[c]) * mix[x]; }
  }
  return out;
}

/** A blur close to a Gaussian of `sigma` pixels. Wide ones are worked out on a smaller copy. */
export function blur(src, w, h, sigma) {
  if (!(sigma > 0.2)) return Float32Array.from(src);
  if (sigma >= 5 && Math.min(w, h) > 24) {
    const k = Math.min(Math.floor(sigma / 2.5), Math.floor(Math.min(w, h) / 12));
    if (k >= 2) {
      const [tw, th] = [Math.ceil(w / k), Math.ceil(h / k)];
      const s = (sigma * tw) / w;
      return enlarge(blur(shrink(src, w, h, tw, th), tw, th, Math.sqrt(Math.max(0.25, s * s - 0.35))), tw, th, w, h);
    }
  }
  const v = (sigma * sigma) / 3; // three boxes
  const r = Math.floor((Math.sqrt(12 * v + 1) - 1) / 2);
  const f = ((2 * r + 1) * (3 * v - r * (r + 1))) / (6 * ((r + 1) * (r + 1) - v));
  return box(box(box(src, w, h, r, f), w, h, r, f), w, h, r, f);
}

/** The average of `src` near each pixel, counting only where `weight` is. */
export function near(src, weight, w, h, sigma, under = blur(weight, w, h, sigma)) {
  const top = new Float32Array(src.length);
  for (let i = 0; i < top.length; i++) top[i] = src[i] * weight[i];
  const out = blur(top, w, h, sigma);
  for (let i = 0; i < out.length; i++) out[i] = (out[i] + 1e-6 * src[i]) / (under[i] + 1e-6);
  return out;
}

/** How far each pixel is from the nearest one where `on` is 0 (Felzenszwalb and Huttenlocher), in pixels. */
export function distance(on, w, h) {
  const far = 1e12;
  const d = new Float64Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = on[i] ? far : 0;
  const m = Math.max(w, h);
  const f = new Float64Array(m);
  const at = new Int32Array(m);
  const z = new Float64Array(m + 1);
  const line = (start, step, n) => {
    for (let q = 0; q < n; q++) f[q] = d[start + q * step];
    let k = 0;
    at[0] = 0;
    z[0] = -Infinity;
    z[1] = Infinity;
    for (let q = 1; q < n; q++) {
      let s = (f[q] + q * q - (f[at[k]] + at[k] * at[k])) / (2 * (q - at[k]));
      while (s <= z[k]) { k--; s = (f[q] + q * q - (f[at[k]] + at[k] * at[k])) / (2 * (q - at[k])); }
      k++;
      at[k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      d[start + q * step] = (q - at[k]) * (q - at[k]) + f[at[k]];
    }
  };
  for (let x = 0; x < w; x++) line(x, w, h);
  for (let y = 0; y < h; y++) line(y * w, 1, w);
  const out = new Float32Array(d.length);
  const most = Math.hypot(w, h);
  for (let i = 0; i < d.length; i++) out[i] = Math.min(most, Math.sqrt(d[i]));
  return out;
}

// The biggest (or with `sign` -1, smallest) value within a few pixels each way.
function closest(src, w, h, r, sign) {
  const mid = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0, o = 0; y < h; y++, o += w) for (let x = 0; x < w; x++) {
    let v = -Infinity;
    for (let i = o + (x < r ? 0 : x - r), e = o + (x + r >= w ? w - 1 : x + r); i <= e; i++) { const s = sign * src[i]; if (s > v) v = s; }
    mid[o + x] = v;
  }
  for (let y = 0, o = 0; y < h; y++, o += w) {
    const [from, to] = [Math.max(0, y - r), Math.min(h - 1, y + r)];
    out.set(mid.subarray(from * w, from * w + w), o);
    for (let j = from + 1; j <= to; j++) for (let x = 0, i = j * w, k = o; x < w; x++, i++, k++) if (mid[i] > out[k]) out[k] = mid[i];
    if (sign < 0) for (let k = o, e = o + w; k < e; k++) out[k] = -out[k];
  }
  return out;
}

/** The biggest value within `r` pixels each way (a square), van Herk style. */
export function highest(src, w, h, r) {
  if (r <= 4) return closest(src, w, h, r, 1);
  const size = 2 * r + 1;
  const pass = (a, n, lines, step, next) => {
    const out = new Float32Array(a.length);
    const len = n + 2 * r;
    const g = new Float32Array(len);
    const b = new Float32Array(len);
    for (let l = 0; l < lines; l++) {
      const o = l * next;
      const v = (i) => (i < r || i >= n + r ? -Infinity : a[o + (i - r) * step]);
      for (let i = 0; i < len; i++) g[i] = i % size ? Math.max(g[i - 1], v(i)) : v(i);
      for (let i = len - 1; i >= 0; i--) b[i] = (i + 1) % size && i < len - 1 ? Math.max(b[i + 1], v(i)) : v(i);
      for (let i = 0; i < n; i++) out[o + i * step] = Math.max(b[i], g[i + 2 * r]);
    }
    return out;
  };
  return pass(pass(src, w, h, 1, w), h, w, w, 1);
}
/** And the smallest. */
export const lowest = (src, w, h, r) => (r <= 4 ? closest(src, w, h, r, -1) : highest(src.map((v) => -v), w, h, r).map((v) => -v));

/** The value `share` of the way up `values` in order: 0.5 is the middle one. Reorders `values`. */
export function rank(values, share) {
  if (!values.length) return 0;
  const v = values.sort();
  const p = clamp(share) * (v.length - 1);
  const i = Math.floor(p);
  return v[i] + (v[Math.min(v.length - 1, i + 1)] - v[i]) * (p - i);
}

/**
 * A guided filter (He et al.): each of `maps` settled along the edges in
 * `guide`. Gives back coefficients rather than pictures, so ones worked out
 * small can be used on the full photo: value = a * guide + b.
 */
export function guided(guide, maps, w, h, r, eps) {
  const n = guide.length;
  const sq = new Float32Array(n);
  for (let i = 0; i < n; i++) sq[i] = guide[i] * guide[i];
  const mg = boxMean(guide, w, h, r);
  const mgg = boxMean(sq, w, h, r);
  return maps.map((src) => {
    const t = new Float32Array(n);
    for (let i = 0; i < n; i++) t[i] = guide[i] * src[i];
    const ms = boxMean(src, w, h, r);
    const mgs = boxMean(t, w, h, r);
    const a = new Float32Array(n);
    const b = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      a[i] = (mgs[i] - mg[i] * ms[i]) / (mgg[i] - mg[i] * mg[i] + eps);
      b[i] = ms[i] - a[i] * mg[i];
    }
    return { a: boxMean(a, w, h, r), b: boxMean(b, w, h, r) };
  });
}

/** The same, following edges in colour as well as brightness, and giving back the settled maps, 0 to 1. */
export function guidedByColour([R, G, B], maps, w, h, r, eps) {
  const n = R.length;
  const t = new Float32Array(n);
  const mul = (p, q) => { for (let i = 0; i < n; i++) t[i] = p[i] * q[i]; return boxMean(t, w, h, r); };
  const [mr, mg, mb] = [R, G, B].map((f) => boxMean(f, w, h, r));
  const [rr, rg, rb, gg, gb, bb] = [mul(R, R), mul(R, G), mul(R, B), mul(G, G), mul(G, B), mul(B, B)];
  // The inverse of each window's colour spread, shared by every map.
  const inv = [0, 1, 2, 3, 4, 5].map(() => new Float32Array(n));
  for (let i = 0; i < n; i++) {
    const A = rr[i] - mr[i] * mr[i] + eps;
    const D = gg[i] - mg[i] * mg[i] + eps;
    const F = bb[i] - mb[i] * mb[i] + eps;
    const P = rg[i] - mr[i] * mg[i];
    const Q = rb[i] - mr[i] * mb[i];
    const E = gb[i] - mg[i] * mb[i];
    const c0 = D * F - E * E;
    const c1 = Q * E - P * F;
    const c2 = P * E - Q * D;
    const k = 1 / (A * c0 + P * c1 + Q * c2);
    inv[0][i] = c0 * k; inv[1][i] = c1 * k; inv[2][i] = c2 * k;
    inv[3][i] = (A * F - Q * Q) * k; inv[4][i] = (P * Q - A * E) * k; inv[5][i] = (A * D - P * P) * k;
  }
  const [a, b, c, d] = [0, 1, 2, 3].map(() => new Float32Array(n));
  return maps.map((src) => {
    const ms = boxMean(src, w, h, r);
    const [sr, sg, sb] = [mul(R, src), mul(G, src), mul(B, src)];
    for (let i = 0; i < n; i++) {
      const x = sr[i] - mr[i] * ms[i];
      const y = sg[i] - mg[i] * ms[i];
      const z = sb[i] - mb[i] * ms[i];
      a[i] = inv[0][i] * x + inv[1][i] * y + inv[2][i] * z;
      b[i] = inv[1][i] * x + inv[3][i] * y + inv[4][i] * z;
      c[i] = inv[2][i] * x + inv[4][i] * y + inv[5][i] * z;
      d[i] = ms[i] - a[i] * mr[i] - b[i] * mg[i] - c[i] * mb[i];
    }
    const [ma, mb2, mc, md] = [a, b, c, d].map((f) => boxMean(f, w, h, r));
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = clamp(ma[i] * R[i] + mb2[i] * G[i] + mc[i] * B[i] + md[i]);
    return out;
  });
}

/** Just the values `keep` says yes to, by index. */
export const pick = (values, keep) => { let n = 0; const out = new Float32Array(values.length); for (let i = 0; i < values.length; i++) if (keep(i)) out[n++] = values[i]; return out.subarray(0, n); };
/** A map of `n` values, each worked out by index. */
export const each = (n, f) => { const out = new Float32Array(n); for (let i = 0; i < n; i++) out[i] = f(i); return out; };

/** `src` with its fine detail smoothed away and its edges kept, counting only where `weight` is: a guided filter, guided by itself. */
export function levels(src, weight, w, h, sigma, eps) {
  const under = blur(weight, w, h, sigma);
  const mean = near(src, weight, w, h, sigma, under);
  const square = near(src.map((v) => v * v), weight, w, h, sigma, under);
  const a = each(src.length, (i) => { const v = Math.max(0, square[i] - mean[i] * mean[i]); return v / (v + eps); });
  const b = each(src.length, (i) => mean[i] * (1 - a[i]));
  const [A, B] = [a, b].map((f) => near(f, weight, w, h, sigma, under));
  return each(src.length, (i) => A[i] * src[i] + B[i]);
}

/** Several maps of the same size woven into one, so a pixel's values sit together in memory. */
export function weave(maps, w, h) {
  const k = maps.length;
  const data = new Float32Array(w * h * k);
  maps.forEach((m, c) => { for (let i = 0, j = c; i < m.length; i++, j += k) data[j] = m[i]; });
  return { data, k, w, h };
}
/** Reads woven maps for a bigger picture, a row at a time: `row(y)` first, then `at(x, out)`. */
export function reader({ data, k, w, h }, W, H) {
  const line = new Float32Array((w + 1) * k);
  const cols = new Int32Array(W);
  const mix = new Float32Array(W);
  for (let x = 0; x < W; x++) { const u = clamp(((x + 0.5) * w) / W - 0.5, 0, w - 1); cols[x] = (u | 0) * k; mix[x] = u - (u | 0); }
  let now = -1;
  return {
    row(y) {
      if (y === now) return;
      now = y;
      const v = clamp(((y + 0.5) * h) / H - 0.5, 0, h - 1);
      const a = (v | 0) * w * k;
      const b = Math.min(h - 1, (v | 0) + 1) * w * k;
      const t = v - (v | 0);
      for (let i = 0; i < w * k; i++) line[i] = data[a + i] + (data[b + i] - data[a + i]) * t;
      for (let c = 0; c < k; c++) line[w * k + c] = line[(w - 1) * k + c];
    },
    at(x, out) {
      const i = cols[x];
      const t = mix[x];
      for (let c = 0; c < k; c++) out[c] = line[i + c] + (line[i + k + c] - line[i + c]) * t;
    },
  };
}
