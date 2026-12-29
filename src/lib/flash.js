// The Rolls look: a photo from a digicam with its flash on. People are hit by
// hard light from the camera, warm and glossy, and the room drops back dark
// behind them. Clean, with no grain.
//
// The flash is worked out, not drawn: lib/people.js says who's in the photo
// (and which of them is hair, skin and clothes), and everything from there is
// arithmetic on the camera's own pixels. lib/flashPeople.js has what the light
// does to people. The rest is here:
// - the camera is exposed for it, so a dim room goes dark and daylight a good
//   deal darker, but lamps hold, the deepest shadows don't go solid, and a blue
//   sky goes pale (lib/sky.js);
// - then film's colour (lib/filmColour.js), a warm glow round lamps and anything
//   else really bright, and a compact camera's bit of sharpening.
// A photo the phone's own flash lit already has most of this, and gets little.
// The numbers come from measuring before-and-after pairs of the look.
//
// The soft parts are worked out on small copies of the photo, then every
// pixel is done on its own. Only arrays in and out: lib/digicam.js has the
// canvas side, and lib/flashWorker.js runs this off the main thread.

import { CAMERA, byteToLight, colourTable, fromLight, hueOf, lightness, look, luma, nearHue, roomTables, toLab, toLight, toLinear, toOklab, toSrgb } from "./filmColour";
import { blur, clamp, each, ease, rank, reader, shrink, weave } from "./filters";
import { eased, lightPeople, sharePerson } from "./flashPeople";
import { fieldSize, trace } from "./outline";
import { findSky } from "./sky";

/** How much of a daylight scene what's behind people is: 0 a dim room or night, 1 full day. `r, g, b` as stored. */
export function daylight([r, g, b], back) {
  let [n, sky, green, light] = [0, 0, 0, 0];
  for (let i = 0; i < r.length; i += 7) {
    if (back && back[i] > 0.1) continue;
    const lin = [toLinear(r[i]), toLinear(g[i]), toLinear(b[i])];
    const [T, A, B] = toOklab(...lin);
    const C = Math.hypot(A, B);
    const h = hueOf(A, B);
    n++;
    light += lightness(luma(...lin));
    sky += nearHue(h, 252, 45) * (ease(0.02, 0.06, C) * ease(0.5, 0.72, T) * (1 - ease(0.17, 0.24, C)) + 0.6 * ease(0.008, 0.02, C) * (1 - ease(0.02, 0.05, C)) * ease(0.78, 0.9, T));
    green += nearHue(h, 130, 30) * ease(0.04, 0.08, C) * ease(0.25, 0.45, T);
  }
  if (n < 30) return 0.5;
  return Math.max(0.3 * ease(52, 68, light / n), ease(0.1, 0.3, (sky + green) / n));
}

// Whether there's nothing but open sky (or a plain wall) above everybody, 0 to
// 1: the top of the photo is bright, and smooth all over.
function openAbove(small, people, w, h) {
  const n = w * Math.round(h * 0.28);
  const t = each(w * h, (i) => Math.cbrt(luma(small[0][i], small[1][i], small[2][i])));
  const near = blur(t, w, h, Math.max(w, h) * 0.012);
  let [open, cells] = [0, 0];
  for (let i = 0; i < n; i++) if (people[i] < 0.1) { cells++; if (t[i] > 0.62 && Math.abs(t[i] - near[i]) < 0.012) open++; }
  return cells > n * 0.3 ? ease(0.7, 0.9, open / cells) : 0;
}

// The room's shade, as a map: corners a little darker, and the thin soft shadow
// a flash beside the lens leaves just behind someone. `people` is where they
// are, or null: with nobody to light, what's in the middle gets a little.
function roomShade(people, w, h, day, flash) {
  const S = Math.max(w, h);
  const night = flash ? 1 - day : 0;
  let shadow = null;
  if (people && day < 0.9) {
    const [dx, dy] = [Math.round(S * 0.01), Math.round(S * 0.007)];
    const moved = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) moved[y * w + x] = people[clamp(y - dy, 0, h - 1) * w + clamp(x + dx, 0, w - 1)];
    shadow = blur(moved, w, h, S * 0.006);
  }
  const shade = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const out = 2 * (((x + 0.5) / w - 0.5) ** 2 + ((y + 0.5) / h - 0.5) ** 2);
    shade[i] = 1 - (people ? 0.28 : 0.45) * night * out;
    if (!people) shade[i] *= 1 + 0.25 * night * (1 - out);
    if (shadow) shade[i] *= 1 - 0.22 * night * shadow[i] * (1 - people[i]);
  }
  return shade;
}

// A compact camera's own sharpening: fine edges a little stronger. Faint
// differences (noise, and what a JPEG leaves) are let be. Takes how much each
// pixel gets from its alpha, and makes that solid again.
function sharpen(px, W, H) {
  const sigma = clamp((1.25 * Math.max(W, H)) / 2048, 0.6, 1.6);
  const k = [0, 1, 2].map((d) => Math.exp((-d * d) / (2 * sigma * sigma)));
  const sum = k[0] + 2 * k[1] + 2 * k[2];
  const [k0, k1, k2] = k.map((v) => v / sum);
  const rows = Array.from({ length: 5 }, () => ({ y: -1, sharp: new Float32Array(W), soft: new Float32Array(W) }));
  const row = (y) => {
    const at = Math.max(0, Math.min(H - 1, y));
    const r = rows[at % 5];
    if (r.y !== at) {
      r.y = at;
      for (let x = 0, j = at * W * 4; x < W; x++, j += 4) r.sharp[x] = luma(px[j], px[j + 1], px[j + 2]);
      const f = r.sharp;
      for (let x = 0; x < W; x++) {
        const [a, b, c, d] = [f[x < 2 ? 0 : x - 2], f[x < 1 ? 0 : x - 1], f[x + 1 < W ? x + 1 : W - 1], f[x + 2 < W ? x + 2 : W - 1]];
        r.soft[x] = f[x] * k0 + (b + c) * k1 + (a + d) * k2;
      }
    }
    return r;
  };
  for (let y = 0; y < H; y++) {
    const [a, b, c, d, e] = [row(y - 2), row(y - 1), row(y), row(y + 1), row(y + 2)];
    for (let x = 0, j = y * W * 4; x < W; x++, j += 4) {
      const v = c.sharp[x] - (c.soft[x] * k0 + (b.soft[x] + d.soft[x]) * k1 + (a.soft[x] + e.soft[x]) * k2);
      const by = v > 1.2 ? v - 1.2 : v < -1.2 ? v + 1.2 : 0;
      if (by) {
        const add = clamp((by * 0.55 * px[j + 3]) / 255, -12, 12);
        px[j] += add;
        px[j + 1] += add;
        px[j + 2] += add;
      }
      px[j + 3] = 255;
    }
  }
}

/**
 * Develops RGBA pixels in place. `who` is what `findPeople` in lib/people.js
 * saw, or null. `flash` off keeps the film colour and leaves the light alone.
 */
export function develop(px, W, H, who = null, { flash = true } = {}) {
  const { w, h } = fieldSize(W, H);
  const n = w * h;

  // A small copy of the photo, as stored and as light.
  const [rgb, lin] = [0, 1].map(() => [0, 1, 2].map(() => new Float32Array(n)));
  const count = new Float32Array(n);
  const col = Int32Array.from({ length: W }, (_, x) => Math.min(w - 1, ((x * w) / W) | 0));
  for (let y = 0; y < H; y++) {
    const row = Math.min(h - 1, ((y * h) / H) | 0) * w;
    for (let x = 0, j = y * W * 4; x < W; x++, j += 4) {
      const i = row + col[x];
      count[i]++;
      for (let c = 0; c < 3; c++) { const v = px[j + c]; rgb[c][i] += v; lin[c][i] += byteToLight[v]; }
    }
  }
  for (let i = 0; i < n; i++) { const k = 1 / count[i]; for (let c = 0; c < 3; c++) { rgb[c][i] *= k / 255; lin[c][i] *= k; } }
  // The soft maps are half that size again.
  const [w2, h2] = [Math.max(4, (w + 1) >> 1), Math.max(4, (h + 1) >> 1)];
  const n2 = w2 * h2;
  const S2 = Math.max(w2, h2);
  const half = (f) => shrink(f, w, h, w2, h2);
  const small = lin.map(half);

  const maps = flash && who ? trace(who, rgb, w, h) : null;
  const m0 = maps && each(n, (i) => clamp(maps.hair[i] + maps.skin[i] + maps.rest[i]));
  const there = Boolean(m0) && m0.reduce((a, b) => a + b, 0) >= n * 0.0015;
  const day = daylight(rgb, there ? m0 : null);
  const open = there ? openAbove(small, half(m0), w2, h2) : 0;
  const film = roomTables((1 - day) * (1 - open));
  const lit = there ? lightPeople({ maps, m0, lin, small, day, open, grey: each(n, (i) => luma(rgb[0][i], rgb[1][i], rgb[2][i])), w, h, w2, h2 }) : null;
  const people = lit?.small;
  const bg = lit ? lit.bg : 1; // how much of the room's light is left

  const clear = people ? each(n2, (i) => 1 - ease(0.01, 0.2, people.m[i])) : new Float32Array(n2).fill(1);
  const sky = findSky(small, clear, w2, h2, ease(0.1, 0.6, day) * (flash ? 1 : 0.5));
  const shade = roomShade(people?.m, w2, h2, day, flash);
  const hold = 0.3 + 0.45 * day; // how far lamps and bright walls keep their light
  const deep = lit ? 0.35 * ease(20, 40, lit.tone.was) : 0; // and the deepest shadows, so they don't go solid
  // What's left of the light in a pixel of the room this bright. `open` is how
  // much sky it is, `about` how bright clear sky is there.
  const roomLight = (y, open, about, dim) => {
    const t = Math.cbrt(y);
    let v = bg + (1 - bg) * (t > 0.6 ? ease(0.6, 1, t) * hold : deep * (1 - ease(0.15, 0.6, t)));
    if (open > 0.002) {
      // A blue sky goes nearly white, and its clouds stay. So does a branch or a wire in front of it.
      const to = Math.min(about + (0.95 - about) * 0.7 + 0.8 * (t - about), 0.985);
      v += ((to / Math.max(t, 0.05)) ** 3 - v) * open * ease(about - 0.32, about - 0.14, t);
    }
    return v * dim;
  };

  // One pixel's light: linear r, g, b in `o`, before and after. `v` is what the soft maps say there.
  const v = new Float32Array(12);
  const lightUp = (o, m, s, hr, blotch, shine, dim, line = 0) => {
    const [r, g, b] = o;
    const y = Math.max(luma(r, g, b), 1e-6);
    const lg = Math.log(Math.max(y, 0.0012));
    const rest = clamp(m - s - hr);
    // Black hair and black clothes stay black.
    const onHair = v[1] > 0 ? v[1] * (0.35 + 0.65 * ease(0.0005, 0.007, y)) : v[1];
    const onRest = v[2] > 0 ? v[2] * (0.35 + 0.65 * ease(0.001, 0.025, y)) : v[2];
    const gain = (v[0] * s + onHair * hr + onRest * rest) / (s + hr + rest + 1e-4)
      + s * (v[6] - lit.even * clamp(lg - v[3], -1.6, 0)) + blotch + Math.min(0, shine)
      - hr * (lg > v[4] ? 0.42 : 0.28) * clamp(lg - v[4], -1, 1.1)
      + 0.1 * rest * clamp(lg - v[5], -1.2, 1);
    // The flash's white light in place of the room's colour (less on clothes, and
    // on hair that's warm already), and blemishes eased a little. So does the
    // grey rim the sky leaves right along the edge of a face.
    const share = m * (1 - 0.6 * rest) * (v[7] > 0 ? 1 - 0.85 * (1 - s) * ease(0.05, 0.5, (r - b) / y) : 1);
    const calm = s * (0.3 + 0.6 * line * ease(0.25, 0.7, 1 - (r - b) / y / Math.max(v[10] - v[11], 0.2)));
    let R = (r + (y * v[10] - r) * calm) * Math.exp(v[7] * share);
    let G = g * Math.exp(v[8] * share);
    let B = (b + (y * v[11] - b) * calm) * Math.exp(v[9] * share);
    const now = m * eased(y, Math.exp(gain));
    const on = now / Math.max(luma(R, G, B), 1e-6);
    const off = dim * (1 - m);
    R = R * on + r * off;
    G = G * on + g * off;
    B = B * on + b * off;
    // Shine is the flash's own light, a warm white, on top of the skin's.
    const lift = shine > 0 ? Math.expm1(shine) * now * (1 - 0.6 * clamp(now)) : 0;
    o[0] = R + 1.12 * lift;
    o[1] = G + 0.98 * lift;
    o[2] = B + 0.8 * lift;
  };
  // And its colour: as stored, from light in `o` to `out`.
  const out = new Float32Array(3);
  let theirs = null;
  const colour = (o, m, s, hr, skyish) => {
    const r = fromLight(o[0]);
    const g = fromLight(o[1]);
    const b = fromLight(o[2]);
    out[0] = 0; out[1] = 0; out[2] = 0;
    const off = 1 - m;
    if (off > 0.002) {
      if (skyish < 0.998) look(film.room, r, g, b, off * (1 - skyish), out);
      if (skyish > 0.002) look(film.sky, r, g, b, off * skyish, out);
    }
    if (m > 0.002) {
      const a = Math.min(m, s);
      const c = Math.min(m - a, hr);
      const e = m - a - c;
      if (a > 0.002) look(theirs.skin, r, g, b, a, out);
      if (c > 0.002) look(theirs.hair, r, g, b, c, out);
      if (e > 0.002) look(theirs.clothes, r, g, b, e, out);
    }
    if (off + m < 1) { out[0] /= off + m; out[1] /= off + m; out[2] /= off + m; }
  };

  // Developed small first: to see what skin comes out like, and where it glows.
  const o = [0, 0, 0];
  const first = [0, 1, 2].map(() => new Float32Array(n2));
  for (let i = 0; i < n2; i++) {
    for (let c = 0; c < 3; c++) o[c] = small[c][i];
    const m = people ? people.m[i] : 0;
    const dim = roomLight(luma(...o), sky.light[i], sky.tone[i], shade[i]);
    if (m > 0.004) {
      for (let c = 0; c < v.length; c++) v[c] = lit.soft.data[i * v.length + c];
      lightUp(o, m, Math.min(m, people.s[i]), Math.min(m, people.hair[i]), people.blotch[i], people.shine[i], dim);
    } else for (let c = 0; c < 3; c++) o[c] *= dim;
    for (let c = 0; c < 3; c++) first[c][i] = o[c];
  }
  if (lit) {
    const labs = [];
    for (let i = 0; i < n2; i++) if (people.s[i] > 0.6) labs.push(toLab(...first.map((f) => toLinear(CAMERA(toSrgb(f[i]))))));
    const [a, b] = labs.length > 20 ? [1, 2].map((k) => rank(Float32Array.from(labs, (lab) => lab[k]), 0.5)) : [20, 22];
    const tone = { ...lit.tone, hue: hueOf(a, b), chroma: Math.hypot(a, b), sky: sky.found };
    theirs = { skin: colourTable("skin", tone), hair: colourTable("hair", tone), clothes: colourTable("clothes", tone) };
  }
  const bright = [0, 1, 2].map(() => new Float32Array(n2));
  for (let i = 0; i < n2; i++) {
    for (let c = 0; c < 3; c++) o[c] = first[c][i];
    colour(o, people ? people.m[i] : 0, people ? people.s[i] : 0, people ? people.hair[i] : 0, sky.colour[i]);
    const [r, g, b] = [toLinear(clamp(out[0])), toLinear(clamp(out[1])), toLinear(clamp(out[2]))];
    const f = ease(0.55, 1, luma(r, g, b));
    bright[0][i] = r * f; bright[1][i] = g * f; bright[2][i] = b * f;
  }
  const glow = bright.map((f, c) => {
    const [tight, loose] = [blur(f, w2, h2, S2 * 0.004), blur(f, w2, h2, S2 * 0.02)];
    return tight.map((t, i) => (0.45 * t + 0.55 * loose[i]) * 0.3 * [1.2, 0.93, 0.72][c]);
  });

  // The photo itself.
  const back = reader(weave([sky.light, shade, sky.colour, ...glow, sky.tone], w2, h2), W, H);
  const soft = lit && reader(lit.soft, W, H);
  const fine = lit && reader(lit.fine, W, H);
  const sides = lit && reader(lit.edge.colours, W, H);
  const bv = new Float32Array(7);
  const fv = new Float32Array(10);
  const ev = new Float32Array(12);
  let seed = 1;
  for (let y = 0; y < H; y++) {
    back.row(y);
    if (fine) fine.row(y);
    for (let x = 0; x < W; x++) {
      const j = (y * W + x) * 4;
      back.at(x, bv);
      o[0] = byteToLight[px[j]]; o[1] = byteToLight[px[j + 1]]; o[2] = byteToLight[px[j + 2]];
      const light = luma(o[0], o[1], o[2]);
      const dim = roomLight(light, bv[0], bv[6], bv[1]);
      let m = 0;
      let s = 0;
      let hr = 0;
      if (fine) {
        fine.at(x, fv);
        const grey = luma(px[j], px[j + 1], px[j + 2]) / 255;
        m = ease(0.05, 0.95, fv[0] * grey + fv[1]);
        if (fv[8] > 0.004 || fv[9] > 0.004) {
          sides.row(y);
          sides.at(x, ev);
          if (fv[8] > 0.004) {
            // Darker than the wall and than them: a shadow on somebody, which this can't tell from the wall.
            const wall = luma(ev[3], ev[4], ev[5]);
            const sure = light < wall && luma(ev[0], ev[1], ev[2]) > wall ? ease(0.45, 0.9, light / wall) : 1;
            m += (sharePerson(o[0], o[1], o[2], ev, 0, 3) - m) * fv[8] * sure;
          }
          if (fv[9] > 0.004) m += (Math.min(m, sharePerson(o[0], o[1], o[2], ev, 6, 9)) - m) * Math.min(1, fv[9]);
        }
        if (m > 0.004) {
          s = clamp(fv[2] * grey + fv[3]) * m;
          hr = Math.min(m - s, clamp(fv[4] * grey + fv[5]) * m);
          soft.row(y);
          soft.at(x, v);
          lightUp(o, m, s, hr, fv[6], fv[7], dim, fv[8]);
        } else m = 0;
      }
      if (!m) { o[0] *= dim; o[1] *= dim; o[2] *= dim; }
      colour(o, m, s, hr, bv[2]);
      // Under half a level of noise, so a smooth sky doesn't band. Not grain: nobody can see it.
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      const dither = (seed >>> 8) / 16777216 - 0.5;
      for (let c = 0; c < 3; c++) {
        const glows = bv[3 + c] > 0.0005 ? fromLight(1 - (1 - toLight(out[c])) * (1 - Math.min(1, bv[3 + c]))) : out[c];
        px[j + c] = glows * 255 + dither;
      }
      px[j + 3] = 255 * (m > 0 ? 1 - 0.65 * s : 0.6); // how much of its sharpening a pixel gets, for `sharpen`: less on skin
    }
  }
  sharpen(px, W, H);
}
