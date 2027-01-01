// Fits the outline of people to what's really in the photo. The small model that
// finds them is a few pixels out in places: it can cut the lit edge off an elbow,
// or take in some of the wall beside a white T-shirt. That hardly shows until the
// light on them and on the wall is different, and then it's a grey strip or a
// pale smudge. So near the outline each pixel's colour is compared with what
// they're wearing just inside it and what's behind them just outside it, and it
// goes with the one it's like. Where the two look alike, or are both a jumble,
// there's no telling, and the model's outline stays.

import { blur, clamp, each, ease, near, nearAll } from "./filters";
import { toLab } from "./filmColour";

/** Moves the edges of `m` (how much of each pixel is a person), and with it `skin` and `rest` (clothes), in place. Hair has its own ways. */
export function fitOutline({ m, hair, skin, rest, head }, { lin, w, h }) {
  const n = w * h;
  const S = Math.max(w, h);
  const by = blur(m, w, h, S * 0.007);
  const wide = blur(m, w, h, S * 0.016);
  const lab = [0, 1, 2].map(() => new Float32Array(n));
  for (let i = 0; i < n; i++) { const c = toLab(lin[0][i], lin[1][i], lin[2][i]); for (let q = 0; q < 3; q++) lab[q][i] = c[q]; }
  const inside = each(n, (i) => ease(0.93, 1, by[i]) * (1 - 0.9 * clamp(hair[i])) + 1e-6);
  const outside = each(n, (i) => 1 - ease(0, 0.07, by[i]) + 1e-6);
  const squares = lab.map((f) => f.map((v) => v * v));
  // What it's like on each side, close by: the middle colour, and how much it varies.
  const model = (weight) => {
    const got = nearAll([...lab, ...squares], weight, w, h, S * 0.024);
    const least = [14, 2, 3]; // (light varies more than colour does, and means less)
    return { mean: got.slice(0, 3), vary: [0, 1, 2].map((q) => each(n, (i) => Math.max(0, got[q + 3][i] - got[q][i] ** 2) + least[q])) };
  };
  const [them, room] = [model(inside), model(outside)];
  const [insideNear, outsideNear] = [inside, outside].map((f) => blur(f, w, h, S * 0.024));
  const [skinIn, restIn] = nearAll([skin, rest], inside, w, h, S * 0.01);
  const beside = blur(each(n, (i) => skin[i] * m[i]), w, h, S * 0.01); // (a tan wall by somebody's hair isn't more of them)
  const [like, sure] = [new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) {
    const edge = 4 * wide[i] * (1 - wide[i]);
    if (edge < 0.05) continue;
    let [score, apart] = [0, 0];
    for (let q = 0; q < 3; q++) {
      const [a, b] = [them.vary[q][i], room.vary[q][i]];
      const [x, y] = [(lab[q][i] - them.mean[q][i]) ** 2, (lab[q][i] - room.mean[q][i]) ** 2];
      score += 0.5 * (Math.min(y / b, 12) - Math.min(x / a, 12)) + 0.5 * clamp(Math.log(b / a), -1, 1);
      apart += (them.mean[q][i] - room.mean[q][i]) ** 2 / (a + b);
    }
    like[i] = clamp(score, -4, 4);
    sure[i] = ease(1.6, 4, apart) * ease(0.12, 0.45, edge) * ease(0.02, 0.08, Math.min(insideNear[i], outsideNear[i])) * (1 - clamp(1.6 * hair[i]));
  }
  // (An edge is a line: a speck that's like the wall isn't a hole in somebody.)
  const score = near(like, sure.map((v) => v + 1e-4), w, h, S * 0.0026);
  for (let i = 0; i < n; i++) {
    if (sure[i] < 0.02) continue;
    const to = ease(-1.3, 1.3, score[i]) - m[i];
    // (Skin's only ever taken in, as nothing else is that colour, but it can be as blue as the sky that lights it. And clothes are only
    // ever taken off, as a dark bush is as like a black shirt as it's like a bush.)
    const bare = ease(0.25, 0.7, skinIn[i] / (skinIn[i] + restIn[i] + 1e-4)) * ease(0.03, 0.15, beside[i]);
    const now = clamp(m[i] + to * sure[i] * (to < 0 ? (1 - bare) * (1 - clamp(1.5 * head[i])) * (1 - clamp(2 * skin[i])) * (1 - ease(0.75, 0.92, by[i])) : bare * (1 - ease(0.05, 0.3, hair[i]))));
    if (now > m[i]) {
      // What's taken in is whatever's just inside there.
      const add = now - m[i];
      const all = skinIn[i] + restIn[i] + 1e-4;
      skin[i] = clamp(skin[i] + (add * skinIn[i]) / all);
      rest[i] = clamp(rest[i] + (add * restIn[i]) / all);
    } else if (m[i] > 1e-3) for (const map of [hair, skin, rest]) map[i] *= now / m[i];
    m[i] = now;
  }
}
