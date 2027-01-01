// How a flash evens out the light on what people wear. It's straight on, so it
// lights all of a hoodie, not just the shoulders the street lamps were on. To
// do the same, this has to know how light each bit of cloth would be if it were
// all lit alike, and a photo only shows cloth times light. What tells them
// apart is how they change: light fades gradually, while a stripe, a seam or
// where a black belt starts is an edge. So the best-lit part of each piece of
// cloth is carried out from there over everything that only changes gradually,
// and stopped at edges (a "Retinex", Land and McCann's).

import { clamp, each, ease, lowest, near } from "./filters";

/**
 * `short`: how far below its own best-lit part each bit of cloth is, as a log, 0
 * or less. `from`: which pixel that part is, or -1, so the murk can borrow its
 * colour. `cloth` is how much of each pixel is clothes.
 */
export function litFrom(cloth, { lin, Y, lg, w, h }) {
  const n = w * h;
  const S = Math.max(w, h);
  const weight = cloth.map((v) => v + 1e-4);
  // Folds and weave aren't what this is about, so they're smoothed over first.
  const fine = near(lg, weight, w, h, S * 0.004);
  const wide = near(lg, weight, w, h, S * 0.014);
  const tint = [0, 2].map((c) => near(each(n, (i) => Math.log(Math.max(lin[c][i], 4e-4)) - lg[i]), each(n, (i) => weight[i] * Math.min(Y[i], 0.5)), w, h, S * 0.006));
  const fades = 1.1 / (0.35 * S); // it's believed less the further it's carried
  // (Right by a white shirt, smoothing makes black look half lit, so each bit goes by the darkest just round it.)
  const sure = lowest(each(n, (i) => (cloth[i] > 0.4 ? Math.min(wide[i], fine[i]) : 9)), w, h, Math.round(S * 0.012));
  const best = each(n, (i) => (cloth[i] > 0.4 ? sure[i] : -99));
  const from = Int32Array.from({ length: n }, (_, i) => (cloth[i] > 0.4 ? i : -1));
  const clear = each(n, (i) => ease(-5.2, -3.6, fine[i])); // colour means nothing in the murk
  // How steep each is at every spot, whichever way it goes: along the edge of a white shirt the light hardly changes, and it mustn't slip across that way.
  const steep = (f) => each(n, (i) => { const [x, y] = [i % w, (i / w) | 0]; const at = (j, k) => (cloth[k] > 0.4 && cloth[j] > 0.4 ? Math.abs(f[j] - f[k]) : 0); return Math.hypot(x && x < w - 1 ? at(i + 1, i - 1) / 2 : 0, y && y < h - 1 ? at(i + w, i - w) / 2 : 0); });
  const [slope, slopeRed, slopeBlue] = [fine, ...tint].map(steep);
  const over = (i, j, far) => {
    if (cloth[j] <= 0.4 || best[j] < -90) return;
    const step = Math.max(Math.abs(fine[i] - fine[j]), slope[i] * far);
    const hue = Math.min(clear[i], clear[j]) * Math.max(Math.abs(tint[0][i] - tint[0][j]) + Math.abs(tint[1][i] - tint[1][j]), (slopeRed[i] + slopeBlue[i]) * far);
    const v = best[j] - far * fades - 2.5 * Math.max(0, step - 0.07 * far) - 1.5 * Math.max(0, hue - 0.03 * far);
    if (v > best[i]) { best[i] = v; from[i] = from[j]; }
  };
  for (let pass = 0; pass < 4; pass++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (cloth[i] <= 0.4) continue; if (x) over(i, i - 1, 1); if (y) { over(i, i - w, 1); if (x) over(i, i - w - 1, 1.41); if (x < w - 1) over(i, i - w + 1, 1.41); } }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (cloth[i] <= 0.4) continue; if (x < w - 1) over(i, i + 1, 1); if (y < h - 1) { over(i, i + w, 1); if (x < w - 1) over(i, i + w + 1, 1.41); if (x) over(i, i + w - 1, 1.41); } }
  }
  const short = near(each(n, (i) => (cloth[i] > 0.4 ? clamp(wide[i] - best[i], -5, 0) : 0)), each(n, (i) => (cloth[i] > 0.4 ? cloth[i] : 0) + 1e-5), w, h, S * 0.012);
  return { short, from };
}
