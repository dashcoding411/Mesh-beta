// The flash itself, mirrored in people's skin and eyes: the small crisp shine
// every compact's flash leaves on a forehead, the bridge and tip of a nose, a
// cheekbone and a chin, down an arm or a shoulder, and the white dot in an eye.
//
// Skin shines where it faces halfway between the light and the lens, which with
// a flash beside the lens is wherever it faces the camera. So it goes by the
// shape:
// - on a face, by where faces.js found the eyes and how far the head is
//   turned. Where each shine sits, and how big, was measured on faces in the
//   look, laid over each other: it slides toward whichever side is nearer;
// - an arm or a shoulder is rounded out from its outline (`inflate`).
// It's never a smooth blob: its edges wander, and the photo's own texture and
// pores break it up. And the photo has its say: nothing shines on brows,
// beards, glasses, or a sliver of forehead between curls.

import { blur, clamp, each, ease, enlarge, near, shrink } from "./filters";

// A scatter of dots, -1 to 1, the same every time for the same spot.
const scatter = (x, y) => { let t = Math.imul(x, 374761393) + Math.imul(y, 668265263); t = Math.imul(t ^ (t >>> 13), 1274126177); return ((t ^ (t >>> 16)) >>> 0) / 2147483648 - 1; };
/** Smooth random bumps, -1 to 1, one to each step of `u` and `v`. */
export function dots(u, v) {
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const [a, b] = [u - i, v - j];
  const [p, q] = [a * a * (3 - 2 * a), b * b * (3 - 2 * b)];
  const top = scatter(i, j) + (scatter(i + 1, j) - scatter(i, j)) * p;
  return top + (scatter(i, j + 1) + (scatter(i + 1, j + 1) - scatter(i, j + 1)) * p - top) * q;
}

// An oval that falls away softly, `along` by `across`, tilted.
function oval(u, v, along, across, tilt) {
  const [c, s] = [Math.cos(tilt), Math.sin(tilt)];
  const q = ((u * c + v * s) / along) ** 2 + ((v * c - u * s) / across) ** 2;
  return q > 7 ? 0 : Math.exp(-q);
}

/**
 * Where a face shines: the forehead, a cheekbone or both, the tip and bridge of
 * the nose, and the chin, each `{ u, v, along, across, tilt, most, roam }`, across and
 * down from between the eyes in units of the distance between them. `turn` is how
 * far the head's turned, with the right of the picture nearer if it's above 0,
 * and `nose` where the tip of the nose is.
 */
export function shinesOf(turn, nose) {
  const nearer = turn < 0 ? -1 : 1;
  const away = Math.min(Math.abs(turn) / 0.35, 1);
  const cheek = (side) => ({ u: side * 0.49 + 0.24 * turn, v: 0.59, along: 0.23, across: 0.105, tilt: -side * 0.78, most: side === nearer ? 1 : clamp(1 - 1.05 * away), roam: 0.14 });
  const [top, length] = [{ u: 0.4 * nose.u, v: 0 }, Math.hypot(0.6 * nose.u, nose.v)];
  return [
    { u: 1.02 * turn, v: -0.54, along: 0.27, across: 0.12, tilt: Math.PI / 2 + 0.16 * nearer * Math.min(Math.abs(turn) * 2, 1), most: 1, roam: 0.22 },
    cheek(-1), cheek(1),
    { u: nose.u, v: nose.v, along: 0.075, across: 0.06, tilt: 0, most: 0.7, roam: 0 },
    { u: 0.3 * top.u + 0.7 * (top.u + nose.u) / 2, v: 0.36 * nose.v, along: 0.28 * length, across: 0.036, tilt: Math.atan2(nose.v, 0.6 * nose.u), most: 0.4, roam: 0 },
    { u: 0.5 * nose.u, v: 1.4, along: 0.16, across: 0.08, tilt: 0, most: 0.5, roam: 0.1 },
  ];
}

/** How much a face shines at (u, v). `big` makes each shine that many times bigger, for the soft glow round it. */
export function faceShine(u, v, shines, big = 1) {
  let most = 0;
  for (const at of shines) if (at.most > most) most = Math.max(most, at.most * oval(u - at.u, v - at.v, at.along * big, at.across * big, at.tilt));
  return most;
}

// Which pixel is at (u, v) on a face, or -1 past the edge of the photo.
const spotOn = (f, u, v, w, h) => {
  const [c, k] = [Math.cos(f.turn) * f.d, Math.sin(f.turn) * f.d];
  const [x, y] = [Math.round(f.x + u * c - v * k), Math.round(f.y + u * k + v * c)];
  return x < 0 || y < 0 || x >= w || y >= h ? -1 : y * w + x;
};
const read = (map, f, u, v, w, h) => { const i = spotOn(f, u, v, w, h); return i < 0 ? 0 : map[i]; };

/**
 * Where the tip of a nose is, across and down from between the eyes in units of
 * the distance between them: the bit that stands out brightest with shade under
 * it, about where it'd be with the head turned so far. `close` and `broad` are
 * the light on skin right there and round about. `sure` is 0 to 1.
 */
export function noseOf(f, turn, s, close, broad, w, h) {
  const at = (u, v) => spotOn(f, u, v, w, h);
  const guess = { u: -0.77 * turn, v: 0.58 };
  let [best, tip] = [-1, { ...guess, sure: 0 }];
  for (let v = 0.4; v <= 0.8; v += 0.03) for (let u = guess.u - 0.33; u <= guess.u + 0.33; u += 0.03) {
    const [i, under] = [at(u, v), at(u, v + 0.2)];
    if (i < 0 || s[i] < 0.5) continue;
    // (Teeth are bright with shade under them too, but there's no ridge running up from them.)
    const [ridge, beside] = [at(0.85 * u, v - 0.22), [-0.27, 0.27].map((way) => at(0.85 * u + way, v - 0.22))];
    const runs = ridge < 0 || beside.some((j) => j < 0) ? 0 : clamp(close[ridge] - 0.5 * (close[beside[0]] + close[beside[1]]), -0.3, 0.3);
    const score = close[i] - broad[i] + 0.35 * (under < 0 ? 0 : clamp(close[i] - close[under], -0.2, 0.5)) + 0.7 * runs - 0.12 * ((u - guess.u) / 0.25) ** 2 - 0.1 * ((v - 0.6) / 0.13) ** 2;
    if (score > best) { best = score; tip = { u, v, sure: ease(0.1, 0.3, score) }; }
  }
  return tip;
}

/** How far a head's turned (radians), by where its eyes sit across the whole of it, hair and all. Above 0, the right of the picture is nearer. */
export function turnOf(f, heads, w, h) {
  const [c, s] = [Math.cos(f.turn) * f.d, Math.sin(f.turn) * f.d];
  const middles = [-1.15, -1, -0.85, -0.7, -0.55, -0.4, -0.25].map((v) => {
    const [left, right] = [-1, 1].map((way) => {
      let [last, missed] = [0.35, 0];
      for (let u = 0.35; u < 2.4 && missed < 4; u += 0.04) {
        const [x, y] = [Math.round(f.x + way * u * c - v * s), Math.round(f.y + way * u * s + v * c)];
        if (x < 0 || y < 0 || x >= w || y >= h || heads[y * w + x] < 0.45) missed++;
        else { missed = 0; last = u; }
      }
      return last;
    });
    return (right - left) / 2;
  }).sort((a, b) => a - b);
  return 0.85 * Math.asin(clamp(middles[3] / 1.4, -0.8, 0.8));
}

// How strongly skin mirrors a light it faces to within an angle whose cosine is
// `c` (GGX: 1 at the middle, and a long soft tail).
const mirrored = (c) => (c <= 0 ? 0 : (0.07 / (Math.min(c, 1) ** 2 * -0.93 + 1)) ** 2);

// Rounds skin out from its outline, the way a balloon fills: an arm comes out as
// round as it's wide. Gives how directly each pixel faces the flash (a cosine),
// and how thick it is there.
export function inflate(skin, w, h) {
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
 * What the flash does to skin's shape, for each pixel: `gloss`, how much of it
 * shines back, 0 to about 1, `glow`, the same for the broad pale light over the
 * front of a face, `facing`, how squarely it faces the flash (a cosine), and
 * `cheeks`, how much of a cheek or a nose it is. `faces`
 * are faces.js's, `s` bare skin, `lg` the log of the photo's brightness,
 * `around` that of plain skin about there, and `wide` about an eye socket.
 */
export function shineOn({ s, head: heads, hair: hairs, m, faces }, { w, h, lg }, around, wide) {
  const n = w * h;
  const S = Math.max(w, h);
  const [hot, core, glow, cover, cheeks] = [0, 1, 2, 3, 4].map(() => new Float32Array(n));
  const hd = each(n, (i) => clamp(heads[i]) * m[i]);
  const skins = each(n, (i) => s[i] + 0.002);
  // Bare, even skin: not brows, a beard, the shade of a curl, or the frame of somebody's glasses.
  const [fine, small] = [blur(lg, w, h, S * 0.0022), blur(lg, w, h, wide * 0.13)];
  const roomy = blur(s, w, h, wide * 0.5);
  const busy = near(each(n, (i) => Math.abs(lg[i] - small[i])), skins, w, h, Math.max(1, wide * 0.25));
  const bare = each(n, (i) => s[i] * ease(-0.5, -0.12, fine[i] - around[i]) * ease(0.45, 0.85, roomy[i]) * (1 - 0.75 * ease(0.06, 0.16, busy[i])));
  for (let f of faces) {
    const byHair = turnOf(f, hd, w, h);
    const light = [0.07, 0.4].map((k) => near(lg, skins, w, h, Math.max(0.8, f.d * k)));
    let nose = noseOf(f, f.seen ? byHair : 0, s, ...light, w, h);
    if (!f.seen) {
      // Glasses can hide eyes. From the front their nose still says where they are.
      const reach = (map, go) => { let far = 0; while (far < 4 && read(map, f, ...go(far), w, h) > 0.4) far += 0.05; return far + 0.01; };
      const [left, right] = [-1, 1].map((way) => reach(s, (far) => [nose.u + way * far, nose.v]));
      const chin = nose.v + reach(hd, (far) => [nose.u, nose.v + far]); // (a forehead over sunglasses goes on much further)
      const front = nose.sure * (1 - ease(0.3, 0.5, Math.abs(byHair))) * ease(0.3, 0.5, Math.min(left, right) / Math.max(left, right)) * ease(1.1, 1.35, chin) * ease(2.9, 2.4, chin) * ease(9, 14, f.d);
      if (front < 0.05) continue;
      const [du, dv] = [0.7 * nose.u * f.d, 0.7 * (nose.v - 0.58) * f.d];
      f = { ...f, x: f.x + du * Math.cos(f.turn) - dv * Math.sin(f.turn), y: f.y + du * Math.sin(f.turn) + dv * Math.cos(f.turn), sure: 0.85 * front };
      nose = { ...nose, u: 0.3 * nose.u, v: nose.v - 0.7 * (nose.v - 0.58) };
    }
    const turn = 0.5 * byHair + 0.5 * clamp(-nose.u / 0.77, -0.7, 0.7);
    // Each goes on the nearest patch of bare skin that'll hold it. A sliver between curls won't.
    // (No two people shine quite alike, and it's less to see on a face that's far off.)
    const size = 0.65 + 0.35 * ease(12, 36, f.d);
    const shines = shinesOf(turn, nose).map((at, k) => {
      const [cos, sin] = [Math.cos(at.tilt), Math.sin(at.tilt)];
      let best = { shows: 0, score: -9 };
      const steps = at.roam ? [-1, -0.5, 0, 0.5, 1] : [0];
      for (const du of steps) for (const dv of steps) {
        const [cu, cv] = [at.u + du * at.roam, at.v + dv * at.roam];
        let [shows, all] = [0, 0];
        for (let p = -1.2; p < 1.3; p += 0.4) for (let q = -1.2; q < 1.3; q += 0.4) {
          const [a, b, weight] = [p * at.along, q * at.across, Math.exp(-p * p - q * q)];
          shows += weight * read(bare, f, cu + a * cos - b * sin, cv + a * sin + b * cos, w, h);
          all += weight;
        }
        shows /= all;
        const score = shows - 0.7 * at.roam * Math.hypot(du, dv);
        if (score > best.score) best = { u: cu, v: cv, shows, score };
      }
      return { ...at, u: best.u, v: best.v, most: at.most * size * ease(0.2, 0.8, best.shows) * (0.88 + 0.2 * scatter(Math.round(f.x) + 31 * k, Math.round(f.y))) };
    });
    const [c, k] = [Math.cos(f.turn) / f.d, Math.sin(f.turn) / f.d];
    const [cx, cy] = [f.x - 0.4 * f.d * Math.sin(f.turn), f.y + 0.4 * f.d * Math.cos(f.turn)];
    const reach = f.d * 2.1;
    const lump = 0.2 * f.d;
    for (let y = Math.max(0, Math.floor(cy - reach)); y < Math.min(h, cy + reach); y++) for (let x = Math.max(0, Math.floor(cx - reach)); x < Math.min(w, cx + reach); x++) {
      const i = y * w + x;
      if (s[i] < 0.02 || heads[i] < 0.2) continue;
      const [X, Y] = [x - f.x, y - f.y];
      const [u, v] = [X * c + Y * k, Y * c - X * k];
      const share = f.sure * ease(1.95, 1.65, Math.hypot(u, (v - 0.4) * 0.92)) * ease(0.2, 0.5, heads[i]);
      if (share <= cover[i]) continue;
      cover[i] = share;
      const [p, q] = [u + 0.06 * dots(x / lump + 3, y / lump), v + 0.06 * dots(x / lump + 40, y / lump + 9)]; // its edges wander
      // A small hot spot, a shine round it, and a broad pale glow round that, over most of the front of a face.
      hot[i] = faceShine(p, q, shines, 0.62);
      core[i] = faceShine(p, q, shines, 1.3);
      glow[i] = 0.55 * faceShine(p, q, shines, 2.7) + 0.45 * Math.exp(-(((u - 0.35 * turn) / 1.05) ** 4) - ((v - 0.42) / 1.25) ** 4);
      cheeks[i] = Math.exp(-(((Math.abs(u - 0.24 * turn) - 0.56) / 0.34) ** 2) - ((v - 0.68) / 0.27) ** 2) + 0.5 * Math.exp(-(((u - nose.u) / 0.2) ** 2) - ((v - nose.v + 0.05) / 0.2) ** 2);
    }
  }

  // Arms, shoulders, and faces from the side.
  const [w2, h2] = [Math.max(8, w >> 1), Math.max(8, h >> 1)];
  const round1 = (on) => { const b = inflate(blur(shrink(on, w, h, w2, h2), w2, h2, 1.2), w2, h2); return [blur(b.facing, w2, h2, Math.max(0.8, wide * 0.12)), b.thick].map((v) => enlarge(v, w2, h2, w, h)); };
  const [facing, thick] = round1(s);
  // Skin under somebody's hair or their neckline doesn't end there, so it doesn't turn away either: that's only so at
  // the edge of an arm. Hair's always over skin. Cloth may be over it, or behind it.
  const [overHair] = round1(each(n, (i) => clamp(s[i] + hairs[i])));
  const [overAll] = round1(m);
  const turned = each(n, (i) => Math.max(facing[i], clamp(overHair[i]) ** 0.6 * clamp(overAll[i]) ** 0.4));

  // What stands out in the photo already: bigger than a pore, smaller than a face.
  const [close, broad] = [0.21, 1.2].map((k) => near(lg, skins, w, h, Math.max(0.8, wide * k)));
  const byHead = blur(hd, w, h, wide * 2.2);
  const lumps = Math.max(4, wide * 1.6);
  const gloss = each(n, (i) => {
    if (s[i] < 0.05) return 0;
    const stands = close[i] - broad[i];
    const neck = ease(0.06, 0.3, byHead[i]) * (1 - ease(0.2, 0.6, heads[i])); // in the shade of a chin
    const [x, y] = [i % w, (i / w) | 0];
    const patchy = 1 + 0.26 * dots(x / lumps + 5, y / lumps + 8) + 0.24 * dots(x / (0.4 * lumps) + 21, y / (0.4 * lumps) + 2); // (skin's never quite smooth)
    const face = (0.2 * hot[i] + 0.27 * core[i]) * clamp(0.75 + 2.6 * stands, 0.25, 1.2) * patchy; // (most where the photo's brightest already, so it sits on the shape that's there)
    const uneven = clamp(0.85 + 0.45 * dots(x / (1.6 * lumps) + 7, y / (1.6 * lumps) + 3), 0.3, 1.3);
    const body = 0.66 * (1 - 0.4 * clamp(heads[i])) * (1 - 0.7 * neck) * mirrored(facing[i]) * ease(S * 0.006, S * 0.016, thick[i]) * (0.3 + 0.7 * ease(-0.08, 0.12, stands)) * uneven;
    return bare[i] * (face * cover[i] + body * (1 - cover[i]));
  });
  return { gloss, glow: each(n, (i) => bare[i] * glow[i] * cover[i]), facing: turned, cheeks: each(n, (i) => cheeks[i] * cover[i]) };
}

/**
 * The spots where a flash would show in people's eyes, `{ x, y, r, sure }` in the
 * full photo's pixels: just above the middle of each iris it can plainly see,
 * and none in an eye that's shut, looking down, or too small. `light` reads how
 * bright a pixel is (a log), and `k` is how many of its pixels go to one of the
 * maps `faces` were found on.
 */
export function glints(faces, light, W, H, k) {
  const out = [];
  for (const f of faces) {
    const D = f.d * k;
    if (!f.seen || f.sure < 0.8 || D < 24) continue;
    const [c, s] = [Math.cos(f.turn) * D, Math.sin(f.turn) * D];
    const r = Math.round(0.24 * D);
    const side = 2 * r + 1;
    for (const which of [-0.5, 0.5]) {
      const [x0, y0] = [Math.round((f.x + 0.5) * k + which * c) - r, Math.round((f.y + 0.5) * k + which * s) - r];
      if (x0 < 0 || y0 < 0 || x0 + side > W || y0 + side > H) continue;
      const soft = blur(each(side * side, (i) => light(x0 + (i % side), y0 + ((i / side) | 0))), side, side, Math.max(0.7, 0.045 * D));
      // An open eye has white to each side of the iris, lashes over it, and lid below it.
      const by = (x, y, u, v) => soft[clamp(Math.round(y + v * D), 0, side - 1) * side + clamp(Math.round(x + u * D), 0, side - 1)];
      const whites = (x, y, way) => Math.max(by(x, y, way * 0.12, 0), by(x, y, way * 0.15, 0), by(x, y, way * 0.15, 0.02)) - by(x, y, 0, 0);
      let [best, ex, ey] = [-Infinity, r, r];
      for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
        const off = Math.hypot(x - r, (y - r) * 1.4) / D;
        const v = -soft[y * side + x] + 0.6 * Math.min(whites(x, y, -1), whites(x, y, 1), 1) - 1.5 * Math.max(0, off - 0.08);
        if (v > best) { best = v; ex = x; ey = y; }
      }
      const above = by(ex, ey, 0, -0.08) - by(ex, ey, 0, 0);
      const sure = ease(0.55, 0.8, Math.min(whites(ex, ey, -1), whites(ex, ey, 1))) * ease(0.6, 1, by(ex, ey, 0, 0.13) - by(ex, ey, 0, 0)) * (1 - ease(0.45, 0.8, above));
      const size = Math.max(0.7, 0.0135 * D);
      if (sure > 0.05) out.push({ x: x0 + ex - 0.4 * size, y: y0 + ey - 0.9 * size, r: size, sure });
    }
  }
  return out;
}
