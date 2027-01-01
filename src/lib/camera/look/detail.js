// Makes a photo clean and crisp before it's lit. Light worked out for a dark
// photo brings up its noise too, and phones leave dim ones soft and blotchy. So:
// - what's only noise mostly goes. The photo is split into layers, from the
//   finest detail to broad shapes, and in each, anything no stronger than the
//   noise in its flattest parts is smoothed down. Real detail is stronger, and
//   stays, and so does a little of the rest: skin with nothing on it looks like wax;
// - colour is cleaned harder than light, as eyes hardly see fine detail in it,
//   and settled on the light's own edges, so it never bleeds past one;
// - then the detail that's left is made as strong as a sharp photo has it: a lot
//   for a soft photo, a little for a crisp one, least on plain skin. An edge
//   gets steeper but hardly overshoots, so there are no halos.
// Nothing's drawn or guessed: it's all arithmetic on what's there.

import { boxMean, clamp, ease, highest, lowest } from "./filters";

const LAYERS = 4;
const MARGIN = 40; // how far what a pixel becomes depends on others
const STRIP = 256; // done this many rows at a time, to go easy on a phone's memory
const TONES = 6; // noise is measured separately for this many brightnesses

// `src` smoothed by a small spline whose taps are `gap` pixels apart (an "a trous" wavelet).
function spread(src, w, h, gap, out, mid) {
  for (let y = 0; y < h; y++) {
    const o = y * w;
    const [from, to] = [Math.min(w, 2 * gap), Math.max(0, w - 2 * gap)];
    const edge = (x) => { const at = (v) => src[o + (v < 0 ? 0 : v >= w ? w - 1 : v)]; mid[o + x] = 0.375 * src[o + x] + 0.25 * (at(x - gap) + at(x + gap)) + 0.0625 * (at(x - 2 * gap) + at(x + 2 * gap)); };
    for (let x = 0; x < from; x++) edge(x);
    for (let i = o + from, e = o + to; i < e; i++) mid[i] = 0.375 * src[i] + 0.25 * (src[i - gap] + src[i + gap]) + 0.0625 * (src[i - 2 * gap] + src[i + 2 * gap]);
    for (let x = Math.max(from, to); x < w; x++) edge(x);
  }
  for (let y = 0; y < h; y++) {
    const row = (v) => Math.max(0, Math.min(h - 1, v)) * w;
    const [a, b, o, c, d] = [row(y - 2 * gap), row(y - gap), y * w, row(y + gap), row(y + 2 * gap)];
    for (let x = 0; x < w; x++) out[o + x] = 0.375 * mid[o + x] + 0.25 * (mid[b + x] + mid[c + x]) + 0.0625 * (mid[a + x] + mid[d + x]);
  }
}

const at = (sorted, share) => sorted[Math.min(sorted.length - 1, (sorted.length * share) | 0)];

/**
 * How noisy a photo is: for each layer, how strong its flattest parts are at
 * each brightness. And how soft it is: how much weaker its finest layers are
 * along the strongest edges than a sharp photo's.
 */
export function measure(Y, W, H) {
  const side = Math.min(96, W, H);
  const cell = 12;
  const [nx, ny] = [Math.min(7, Math.floor(W / side)), Math.min(9, Math.floor(H / side))];
  const found = Array.from({ length: LAYERS }, () => Array.from({ length: TONES }, () => []));
  const cells = [];
  const [tile, mid] = [new Float32Array(side * side), new Float32Array(side * side)];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const [x0, y0] = [Math.round(((W - side) * (i + 0.5)) / nx), Math.round(((H - side) * (j + 0.5)) / ny)];
    for (let y = 0; y < side; y++) tile.set(Y.subarray((y0 + y) * W + x0, (y0 + y) * W + x0 + side), y * side);
    let now = tile;
    const layers = [];
    for (let k = 0; k < LAYERS; k++) { const next = new Float32Array(tile.length); spread(now, side, side, 1 << k, next, mid); layers.push([now === tile ? Float32Array.from(tile) : now, next]); now = next; }
    for (let v = cell; v + cell <= side - cell; v += cell) for (let u = cell; u + cell <= side - cell; u += cell) {
      const e = new Float32Array(LAYERS);
      let mean = 0;
      for (let y = v; y < v + cell; y++) for (let x = u; x < u + cell; x++) { const o = y * side + x; mean += now[o]; for (let k = 0; k < LAYERS; k++) e[k] += (layers[k][0][o] - layers[k][1][o]) ** 2; }
      const tone = Math.min(TONES - 1, Math.floor((mean / (cell * cell) / 256) * TONES));
      for (let k = 0; k < LAYERS; k++) { e[k] = Math.sqrt(e[k] / (cell * cell)); found[k][tone].push(e[k]); }
      cells.push(e);
    }
  }
  const noise = found.map((tones) => {
    const got = tones.map((v) => (v.length > 7 ? at(v.sort((a, b) => a - b), 0.12) : -1));
    const known = got.filter((v) => v >= 0);
    // Water or leaves with no flat part to them aren't noise: a photo has about
    // as much of that wherever you look.
    const least = known.length ? Math.max(0.15, Math.min(...known)) : 1;
    return got.map((v) => (v >= 0 ? Math.min(v, least * 2.2) : least * 1.5));
  });
  cells.sort((a, b) => b[1] - a[1]);
  const top = cells.slice(0, Math.max(12, Math.round(cells.length * 0.06)));
  const strength = noise.map((_, k) => Math.sqrt(top.reduce((sum, e) => sum + e[k] ** 2, 0) / Math.max(1, top.length)));
  return { noise, soft: [strength[0] / Math.max(strength[1], 0.01), strength[1] / Math.max(strength[2], 0.01)] };
}

// Colour, cleaned: for blue and red less the light, how each follows the light
// round here (a guided filter), worked out at half size.
function colours(px, Y, W, H, r, eps) {
  const [w, h] = [(W + 1) >> 1, (H + 1) >> 1];
  const [y2, blue, red] = [0, 1, 2].map(() => new Float32Array(w * h));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [X0, X1, Y0, Y1] = [2 * x, Math.min(W - 1, 2 * x + 1), 2 * y * W, Math.min(H - 1, 2 * y + 1) * W];
    const o = y * w + x;
    let [l, b, c] = [0, 0, 0];
    for (const i of [Y0 + X0, Y0 + X1, Y1 + X0, Y1 + X1]) { l += Y[i]; b += px[i * 4 + 2]; c += px[i * 4]; }
    y2[o] = l / 4; blue[o] = (b - l) / 4; red[o] = (c - l) / 4;
  }
  const mean = (f) => boxMean(f, w, h, r);
  const m = mean(y2);
  const vary = mean(y2.map((v) => v * v));
  return { w, h, maps: [blue, red].flatMap((f) => {
    const mf = mean(f);
    const both = mean(f.map((v, i) => v * y2[i]));
    const [a, b] = [new Float32Array(w * h), new Float32Array(w * h)];
    for (let i = 0; i < a.length; i++) { a[i] = (both[i] - m[i] * mf[i]) / (vary[i] - m[i] * m[i] + eps); b[i] = mf[i] - a[i] * m[i]; }
    return [mean(a), mean(b)];
  }) };
}

/**
 * Cleans and sharpens RGBA pixels in place. `who`, if there's anyone in it, is a
 * reader (filters.js) of three maps: how much of a pixel is a person, how much
 * is plain skin, how much is cloth (whose weave is sharp enough already), and how much each bit of them is to be
 * lit up, in logs: that brings up its noise as well, so it's cleaned harder for it. What's behind them is cleaned but hardly sharpened, so
 * they stand out from it. Leaves the light of each pixel, cleaned but not sharpened, in its alpha. Gives how `soft` the photo is.
 */
export function crispen(px, W, H, who = null) {
  const Y = new Float32Array(W * H);
  for (let i = 0, j = 0; i < Y.length; i++, j += 4) Y[i] = 0.299 * px[j] + 0.587 * px[j + 1] + 0.114 * px[j + 2];
  const { noise, soft } = measure(Y, W, H);
  const scale = Math.max(W, H) / 2048;
  const tint = colours(px, Y, W, H, Math.max(2, Math.round(4 * scale)), 6);

  // How much stronger each layer gets: up to what a sharp photo has.
  const second = clamp(0.95 / clamp(soft[1], 0.4, 1.2), 1, 1.7);
  const first = clamp((0.95 / clamp(soft[0], 0.35, 1.2)) * second, 1, 2);
  const boost = [first * 1.25, second * 1.22, 1.12, 1];
  const reach = first > 1.9 ? 3 : 2;

  const rows = Math.min(H, STRIP) + 2 * MARGIN;
  const size = W * rows;
  const [a, b, mid, calm, sharp] = Array.from({ length: 5 }, () => new Float32Array(size));
  const [people, plain, cloth, harder] = [new Float32Array(size).fill(0.35), new Float32Array(size), new Float32Array(size), new Float32Array(size)];
  const about = new Float32Array(4);
  const [under, more] = [new Float32Array(256), new Float32Array(256)];
  const limit = noise.map((tones) => tones.map((v) => clamp(v, 0.2, 5)));
  for (let from = 0; from < H; from += STRIP) {
    const [y0, y1] = [Math.max(0, from - MARGIN), Math.min(H, from + STRIP + MARGIN)];
    const h = y1 - y0;
    const n = W * h;
    const part = (f) => f.subarray(0, n);
    if (who) for (let y = y0, i = 0; y < y1; y++) { who.row(y); for (let x = 0; x < W; x++, i++) { who.at(x, about); people[i] = about[0]; plain[i] = about[1]; cloth[i] = about[2]; harder[i] = ((1 + 0.9 * clamp(about[3] - 0.6, 0, 1.8)) ** 2 - 1) * people[i]; } }
    let now = Y.slice(y0 * W, y1 * W);
    const [c, s] = [part(calm).fill(0), part(sharp).fill(0)];
    let spare = part(a);
    for (let k = 0; k < LAYERS; k++) {
      const next = spare;
      spread(now, W, h, 1 << k, next, part(mid));
      const d = part(b);
      for (let i = 0; i < n; i++) d[i] = (now[i] - next[i]) ** 2;
      const power = boxMean(d, W, h, Math.max(1, Math.min(5, 1 << k)));
      // What counts as noise at each brightness, and how much more does on plain skin.
      const strict = [1.35, 1.4, 1.3, 1.1][k];
      const least = [0.3, 0.35, 0.4, 0.5][k];
      for (let v = 0; v < 256; v++) {
        const t = clamp(((v + 0.5) / 256) * TONES - 0.5, 0, TONES - 1);
        const j = t | 0;
        const sigma = limit[k][j] + (limit[k][Math.min(TONES - 1, j + 1)] - limit[k][j]) * (t - j);
        under[v] = (strict * sigma) ** 2;
        more[v] = (strict * sigma * (1 + 0.25 * ease(0.4, 1, sigma))) ** 2 - under[v];
      }
      // (Strands are as sharp as they'll look natural: any more and hair looks like wire.)
      const [strong, less, woven, wiry] = [boost[k] - 1, Math.min(boost[k], k ? 1 : 1.35) - boost[k], -(boost[k] - 1) * (k ? 0.35 : 0.6), -(boost[k] - 1) * (k > 1 ? 0 : 0.6)];
      for (let i = 0; i < n; i++) {
        const v = next[i] < 0 ? 0 : next[i] > 255 ? 255 : next[i] | 0;
        const p = plain[i];
        const keep = Math.max(least / (1 + 0.35 * harder[i]), 1 - ((under[v] + more[v] * p) * (1 + harder[i])) / (power[i] + 1e-3));
        const kept = (now[i] - next[i]) * keep;
        c[i] += kept;
        const hair = people[i] - p - cloth[i];
        s[i] += kept * (1 + (strong + less * p + woven * cloth[i] + (hair > 0 ? wiry * hair : 0)) * people[i]);
      }
      spare = now;
      now = next;
    }
    for (let i = 0; i < n; i++) { c[i] += now[i]; s[i] += now[i]; }
    // No halos: hardly past the lightest and darkest right round it.
    const [hi, lo] = [highest(c, W, h, reach), lowest(c, W, h, reach)];
    for (let y = from; y < Math.min(H, from + STRIP); y++) {
      const v = clamp((y + 0.5) / 2 - 0.5, 0, tint.h - 1);
      const [v0, tv] = [v | 0, v - (v | 0)];
      const [r0, r1] = [v0 * tint.w, Math.min(tint.h - 1, v0 + 1) * tint.w];
      for (let x = 0, i = (y - y0) * W, j = y * W * 4; x < W; x++, i++, j += 4) {
        const over = 0.14 * (hi[i] - lo[i]) + 0.6;
        const light = clamp(s[i], lo[i] - over, hi[i] + over);
        const u = clamp((x + 0.5) / 2 - 0.5, 0, tint.w - 1);
        const [u0, tu] = [u | 0, u - (u | 0)];
        const u1 = Math.min(tint.w - 1, u0 + 1);
        const read = (m) => { const top = m[r0 + u0] + (m[r0 + u1] - m[r0 + u0]) * tu; const low = m[r1 + u0] + (m[r1 + u1] - m[r1 + u0]) * tu; return top + (low - top) * tv; };
        const [ab, bb, ar, br] = tint.maps;
        const was = Y[y * W + x];
        // Colour that's really there, like a small red logo, is far stronger than noise.
        let blue = read(ab) * c[i] + read(bb);
        let red = read(ar) * c[i] + read(br);
        const [db, dr] = [px[j + 2] - was - blue, px[j] - was - red];
        const real = ease(6, 18, Math.hypot(db, dr));
        blue += db * real;
        red += dr * real;
        const [R, B] = [light + red, light + blue];
        const G = (light - 0.299 * R - 0.114 * B) / 0.587;
        px[j] = R;
        px[j + 1] = G;
        px[j + 2] = B;
        px[j + 3] = 0.2126 * R + 0.7152 * G + 0.0722 * B + c[i] - light;
      }
    }
  }
  return { noise, soft, boost };
}
