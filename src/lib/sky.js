// Finds a blue daytime sky in a Rolls photo, for lib/flash.js: a flash photo
// taken in daylight has a pale, nearly white one. Arithmetic on a small copy of
// the photo: what's blue, bright and smooth is sky, with its clouds, up to the
// edges of whatever is in front of it.

import { blur, clamp, ease, near } from "./filters";
import { DEG, nearHue, toOklab } from "./filmColour";

// The best smooth surface (quadratic) through `z`, counting each point by its
// `weight`, as a map. Clear sky is one: it changes slowly from side to side.
function surface(z, weight, w, h) {
  const at = (x, y) => { const [u, v] = [(2 * x) / w - 1, (2 * y) / h - 1]; return [1, u, v, u * v, u * u, v * v]; };
  // Least squares: six equations, one for each term.
  const m = Array.from({ length: 6 }, () => new Float64Array(7));
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const i = y * w + x;
    if (weight[i] < 0.05) continue;
    const p = at(x, y);
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) m[r][c] += weight[i] * p[r] * p[c];
      m[r][6] += weight[i] * p[r] * z[i];
    }
  }
  for (let r = 0; r < 6; r++) m[r][r] += 1e-3 * (m[0][0] + 1); // steady when there's only a scrap of sky
  for (let r = 0; r < 6; r++) for (let q = r + 1; q < 6; q++) {
    const k = m[q][r] / m[r][r];
    for (let c = r; c < 7; c++) m[q][c] -= k * m[r][c];
  }
  const k = new Float64Array(6);
  for (let r = 5; r >= 0; r--) {
    let v = m[r][6];
    for (let c = r + 1; c < 6; c++) v -= m[r][c] * k[c];
    k[r] = v / m[r][r];
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = at(x, y);
    let v = 0;
    for (let c = 0; c < 6; c++) v += k[c] * p[c];
    out[y * w + x] = v;
  }
  return out;
}

/**
 * The sky, as maps: how much of each pixel is sky (`light`), how much of its
 * blue goes (`colour`), and how bright clear sky is there (`tone`, Oklab
 * lightness); `found` is whether there is one. `rgb` is the small copy, three
 * Float32Arrays of linear light, `clear` where nobody is, and `day` how much of
 * a daytime photo it is, both 0 to 1.
 */
export function findSky(rgb, clear, w, h, day) {
  const n = w * h;
  const map = (f) => { const out = new Float32Array(n); for (let i = 0; i < n; i++) out[i] = f(i); return out; };
  const [tone, blue, other] = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  if (day > 0) for (let i = 0; i < n; i++) {
    const [T, A, B] = toOklab(rgb[0][i], rgb[1][i], rgb[2][i]);
    const C = Math.hypot(A, B);
    const hue = Math.atan2(B, A) / DEG;
    tone[i] = T;
    blue[i] = nearHue(hue, 250, 45) * ease(0.012, 0.05, C) * ease(0.44, 0.62, T) * (1 - ease(0.17, 0.24, C)) * day;
    other[i] = ease(0.03, 0.07, C) * (1 - nearHue(hue, 252, 38)); // a flag, a tree
  }
  const seen = map((i) => blue[i] * clear[i]);
  if (seen.filter((v) => v > 0.5).length < n * 0.01) return { light: new Float32Array(n), colour: blue, tone, found: false };

  // Under someone's outline, and between their curls, it carries on from the
  // sky beside them, so there's no ring round their head.
  const S = Math.max(w, h);
  const [beside, about] = [0.005, 0.03].map((s) => blur(clear, w, h, S * s));
  const carryOn = (m) => {
    const [a, b] = [near(m, clear, w, h, S * 0.005, beside), near(m, clear, w, h, S * 0.03, about)];
    return map((i) => m[i] * clear[i] + (1 - clear[i]) * (b[i] + (a[i] - b[i]) * ease(0.02, 0.2, beside[i])) * ease(0.002, 0.02, about[i]));
  };
  const T = carryOn(tone);

  // Hills in the haze are blue too, but darker than the sky would be there.
  let sky = surface(T, seen, w, h);
  for (let go = 0; go < 5; go++) sky = surface(T, map((i) => seen[i] * (T[i] > sky[i] - 0.06 + 0.01 * go ? 1 : 0)), w, h);
  const up = map((i) => ease(-0.17, -0.08, T[i] - sky[i]));
  // Clouds aren't blue, but they have sky all round them.
  const open = near(map((i) => blue[i] * up[i]), map((i) => clear[i] * (1 - blue[i] * (1 - up[i]))), w, h, S * 0.02);
  const wide = near(blue, clear, w, h, S * 0.02);
  const light = new Float32Array(n);
  const colour = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const plain = 1 - other[i] * clear[i];
    light[i] = clamp(open[i] * 1.5 - 0.25) * up[i] * plain;
    colour[i] = Math.max(clamp(wide[i] * 1.5) * ease(0.42, 0.62, T[i]) * plain, blue[i]) * (0.6 + 0.4 * light[i]);
  }
  return { light: carryOn(light), colour: carryOn(colour), tone: sky.map((v) => clamp(v, 0.4, 0.97)), found: true };
}
