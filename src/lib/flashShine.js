// The flash itself, mirrored in people's skin: the crisp white shine every
// compact's flash leaves on a forehead, a nose, a cheekbone or a shoulder. It's
// worked out the way light really does it. Skin shines where it faces halfway
// between the light and the lens, and with a flash beside the lens that's
// wherever it faces the camera. So all it needs is the shape:
// - a face is a head in 3D (`HEAD`), put where lib/faces.js found the eyes, nose
//   and mouth, and tilted and turned to match, so the shine moves round with it;
// - an arm or a shoulder is rounded out from its outline (`inflate`).
// Then the photo has its say: shine catches on what already stands out in it, and
// not on brows, beards, or hair across a forehead.

import { findFaces } from "./faces";
import { blur, clamp, each, ease, enlarge, near, shrink } from "./filters";

// How far a head comes toward the camera at (u, v), in units of the distance
// between the eyes, across and down from the middle of them.
function depth(u, v) {
  const bump = (x, y, rx, ry) => Math.exp(-(((u - x) / rx) ** 2) - ((v - y) / ry) ** 2);
  const both = (x, y, rx, ry) => bump(-x, y, rx, ry) + bump(x, y, rx, ry);
  const skull = 1.25 * Math.sqrt(Math.max(0, 1 - (u / 1.2) ** 2 - Math.abs((v - 0.16) / 1.85) ** 3.4));
  // The bridge of the nose, then its tip.
  const along = clamp((v + 0.15) / 0.7);
  const bridge = (0.06 + 0.2 * along) * (1 - ease(0.5, 0.78, v)) * ease(-0.35, -0.1, v);
  return skull + bridge * Math.exp(-((u / (0.14 + 0.05 * along)) ** 2)) + 0.24 * bump(0, 0.56, 0.2, 0.15)
    + 0.18 * both(0.7, 0.5, 0.4, 0.32) - 0.12 * both(0.5, 0, 0.25, 0.15) + 0.12 * bump(0, 1.52, 0.3, 0.2);
}

// The head once, as a grid: how far forward each spot is, and which way it faces.
const [GW, GH] = [121, 161];
const [U0, U1, V0, V1] = [-1.18, 1.18, -1.25, 1.95];
let made = null;
function head() {
  if (made) return made;
  const e = 0.012;
  const g = new Float32Array(GW * GH * 4);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const [u, v] = [U0 + ((U1 - U0) * i) / (GW - 1), V0 + ((V1 - V0) * j) / (GH - 1)];
    const [x, y] = [-(depth(u + e, v) - depth(u - e, v)) / (2 * e), -(depth(u, v + e) - depth(u, v - e)) / (2 * e)];
    const k = 1 / Math.hypot(x, y, 1);
    g.set([depth(u, v), x * k, y * k, k], (j * GW + i) * 4);
  }
  made = { g, eyes: depth(0.5, 0) };
  return made;
}

// How strongly skin mirrors a light it faces to within an angle whose cosine is
// `c`: a tight bright core, and a soft wide lobe round it (GGX, 1 at the middle).
const lobe = (c, a) => { const a2 = a * a; return (a2 / (c * c * (a2 - 1) + 1)) ** 2; };
const mirrored = (c) => (c <= 0 ? 0 : 0.62 * lobe(c, 0.17) + 0.3 * lobe(c, 0.34) + 0.14 * lobe(c, 0.62));

// How far a head's turned (radians), by its outline: a face turned away has more
// cheek on one side of its eyes than on the other. `skin` is how much of a pixel is face.
function turned(f, skin, w, h) {
  const [cos, sin] = [Math.cos(f.turn) * f.d, Math.sin(f.turn) * f.d];
  const far = (way) => {
    const ends = [0.2, 0.35, 0.5, 0.65, 0.8].map((v) => {
      let u = 0.3;
      for (; u < 1.8; u += 0.04) {
        const [x, y] = [Math.round(f.x + way * u * cos - v * sin), Math.round(f.y + way * u * sin + v * cos)];
        if (x < 0 || y < 0 || x >= w || y >= h || skin[y * w + x] < 0.4) break;
      }
      return u;
    }).sort((a, b) => a - b);
    return ends[2];
  };
  return clamp(0.75 * Math.asin(clamp((far(-1) - far(1)) / 2.2, -0.75, 0.75)) + 0.12 * f.yaw, -0.7, 0.7);
}

// Draws a face's shine: into `gloss`, with `cover` saying how sure of it to be.
function onFace(f, skin, w, h, gloss, cover) {
  const { g, eyes } = head();
  const [cos, sin] = [Math.cos(f.turn) * f.d, Math.sin(f.turn) * f.d];
  const yaw = turned(f, skin, w, h);
  const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)];
  const reach = Math.ceil(f.d * 2.4);
  const [x0, y0] = [Math.floor(f.x) - reach, Math.floor(f.y) - reach];
  const side = 2 * reach + 1;
  const [front, sum, count] = [new Float32Array(side * side).fill(-9), new Float32Array(side * side), new Float32Array(side * side)];
  const step = Math.min(0.02, 0.45 / f.d);
  for (let v = V0; v <= V1; v += step) for (let u = U0; u <= U1; u += step) {
    const at = (Math.round(((v - V0) / (V1 - V0)) * (GH - 1)) * GW + Math.round(((u - U0) / (U1 - U0)) * (GW - 1))) * 4;
    const z = g[at] - eyes;
    // Turned with the head.
    const X = u * cy + z * sy;
    const Z = z * cy - u * sy;
    const nx = g[at + 1] * cy + g[at + 3] * sy;
    const nz = g[at + 3] * cy - g[at + 1] * sy;
    if (nz <= 0.1) continue;
    const px = Math.round(f.x + X * cos - v * sin) - x0;
    const py = Math.round(f.y + X * sin + v * cos) - y0;
    if (px < 0 || py < 0 || px >= side || py >= side) continue;
    const i = py * side + px;
    if (Z < front[i] - 0.12) continue; // behind something, like the far side of a nose
    if (Z > front[i] + 0.12) { sum[i] = 0; count[i] = 0; }
    front[i] = Math.max(front[i], Z);
    // Halfway to a camera about an arm and a half away, with its flash just above the lens.
    const [hx, hy] = [-X / 17, -v / 17 - 0.09];
    // (Round a mouth it's all folds and stubble, which don't shine.)
    const mouth = 1 - 0.85 * Math.exp(-((u / 0.5) ** 4) - ((v - 1.06) / 0.24) ** 4);
    // A nose always catches it, however it's turned: a line down the bridge, and the tip.
    const nose = 0.8 * Math.exp(-((u / 0.09) ** 2) - ((v - 0.52) / 0.09) ** 2) + 0.42 * Math.exp(-((u / 0.045) ** 2) - ((v - 0.18) / 0.2) ** 2);
    sum[i] += Math.max(nose, mouth * mirrored((nx * hx + g[at + 2] * hy + nz) / Math.hypot(hx, hy, 1)));
    count[i]++;
  }
  const there = count.map((c) => (c ? 1 : 0));
  const value = sum.map((v, i) => (count[i] ? v / count[i] : 0));
  const smooth = near(value, there, side, side, Math.max(0.6, f.d * 0.018));
  const edge = blur(there, side, side, Math.max(0.8, f.d * 0.06));
  const sure = ease(0.25, 0.5, f.sure);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const [X, Y] = [x + x0, y + y0];
    if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
    const [i, j] = [y * side + x, Y * w + X];
    const share = sure * ease(0.4, 0.9, edge[i]);
    if (share > cover[j]) { cover[j] = share; gloss[j] = smooth[i]; }
  }
}

// Rounds skin out from its outline, the way a balloon fills: an arm comes out as
// round as it's wide. Gives how directly each pixel faces the flash (a cosine),
// and how thick it is there.
function inflate(skin, w, h) {
  const levels = [{ on: skin, w, h }];
  while (Math.min(levels[0].w, levels[0].h) > 28) {
    const { on, w: a, h: b } = levels[0];
    const [c, d] = [Math.max(4, a >> 1), Math.max(4, b >> 1)];
    levels.unshift({ on: shrink(on, a, b, c, d), w: c, h: d });
  }
  let up = null;
  for (const { on, w: a, h: b } of levels) {
    const z = up ? enlarge(up.z, up.w, up.h, a, b).map((v) => v * 4) : new Float32Array(a * b);
    for (let pass = 0; pass < 24; pass++) {
      for (let odd = 0; odd < 2; odd++) for (let y = 1; y < b - 1; y++) for (let x = 1 + ((y + odd) & 1); x < a - 1; x += 2) {
        const i = y * a + x;
        z[i] = on[i] > 0.5 ? (z[i - 1] + z[i + 1] + z[i - a] + z[i + a] + 3) / 4 : 0;
      }
      // A leg cut off by the edge of the photo doesn't end there.
      for (let x = 0; x < a; x++) { z[x] = z[a + x]; z[(b - 1) * a + x] = z[(b - 2) * a + x]; }
      for (let y = 0; y < b; y++) { z[y * a] = z[y * a + 1]; z[y * a + a - 1] = z[y * a + a - 2]; }
    }
    up = { z, w: a, h: b };
  }
  const { z } = up;
  const facing = new Float32Array(w * h);
  const thick = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (z[i] <= 0) continue;
    const [gx, gy, gz] = [-(z[i + 1] - z[i - 1]) / 4, -(z[i + w] - z[i - w]) / 4, Math.sqrt(z[i])];
    facing[i] = (gx * 0.03 - gy * 0.1 + gz) / Math.hypot(gx, gy, gz) / 1.0055;
    thick[i] = gz;
  }
  return { facing, thick };
}

/**
 * How much of the flash shines back from each pixel, 0 to about 1. `s` is bare
 * skin, `head` faces and hair, `lg` the log of the photo's brightness, and
 * `around` that of plain skin about there. `eyes` is how far apart eyes are here,
 * in pixels: pores go by it.
 */
export function shineOn({ s, skin, head: heads, m }, { w, h, lg }, around, wide) {
  const n = w * h;
  const S = Math.max(w, h);
  const face = each(n, (i) => (heads[i] > 0.5 ? clamp(skin[i]) * m[i] : 0));
  const faces = findFaces({ light: lg, face }, w, h);
  const [gloss, cover] = [new Float32Array(n), new Float32Array(n)];
  for (const f of faces) if (f.seen) onFace(f, face, w, h, gloss, cover);

  // Arms, shoulders, and faces from the side.
  const [w2, h2] = [Math.max(8, w >> 1), Math.max(8, h >> 1)];
  const round = inflate(blur(shrink(s, w, h, w2, h2), w2, h2, 1.2), w2, h2);
  const facing = enlarge(blur(round.facing, w2, h2, Math.max(0.8, wide * 0.12)), w2, h2, w, h);
  const thick = enlarge(round.thick, w2, h2, w, h);

  // What stands out in the photo already: bigger than a pore, smaller than a face.
  const skins = each(n, (i) => s[i] + 0.002);
  const [close, broad] = [0.3, 1.5].map((k) => near(lg, skins, w, h, Math.max(0.8, wide * k)));
  const fine = blur(lg, w, h, S * 0.0022);
  const roomy = blur(s, w, h, wide * 0.55); // a sliver of forehead between curls doesn't gleam
  const byHead = blur(each(n, (i) => heads[i] * m[i]), w, h, wide * 2.2);
  const out = each(n, (i) => {
    if (s[i] < 0.05) return 0;
    const stands = close[i] - broad[i];
    const bare = s[i] * ease(-0.5, -0.12, fine[i] - around[i]) * ease(0.5, 0.9, roomy[i]); // not brows, beards or strands of hair
    const face = gloss[i] * clamp(0.8 + 1.4 * stands, 0.4, 1.05);
    const neck = ease(0.06, 0.3, byHead[i]) * (1 - ease(0.2, 0.6, heads[i])); // in the shade of a chin
    const body = 0.75 * (1 - 0.7 * neck) * mirrored(facing[i]) * ease(S * 0.008, S * 0.02, thick[i]) * (0.12 + 0.88 * ease(-0.03, 0.09, stands));
    return bare * (face * cover[i] + body * (1 - cover[i]));
  });
  return { gloss: out, eyes: faces.length ? Math.max(...faces.map((f) => f.d)) : wide * 3 };
}
