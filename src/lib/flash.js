// The Rolls look: a photo from a compact camera with its flash on. Bright,
// natural skin, real blacks, rich colour, and a room that falls away behind.
//
// It's done the way a photo lab would do it, in two steps:
// - the light. If the phone's own flash lit the photo that's right already, and
//   only needs exposing for people's faces. If nothing did, they're given a
//   flash's worth, and the room is left darker (lib/flashPeople.js);
// - the print. One curve and one set of colours for everything in the photo
//   (lib/filmColour.js), once it's been cleaned and made crisp (lib/detail.js).
// People are only found, never drawn: lib/people.js says where they are, and
// everything from there is arithmetic on the camera's own pixels. The numbers
// were tuned on before-and-after pairs of the look, and on photos from real
// compact cameras with their flash on.
//
// The light is worked out on a small copy of the photo, then every pixel is
// done on its own. Only arrays in and out: lib/digicam.js has the canvas side,
// and lib/flashWorker.js runs this off the main thread.

import { crispen } from "./detail";
import { byteToLight, hueOf, lightness, luma, luminance, nearHue, print, printColour, printTable, stored, toLinear, toOklab } from "./filmColour";
import { blur, clamp, each, ease, guided, pick, rank, reader, weave } from "./filters";
import { lightPeople, peopleIn } from "./flashPeople";
import { fieldSize } from "./outline";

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

// A small copy of the photo: `rgb` as stored, 0 to 1, `lin` as light, `Y` how
// bright each pixel is and `lg` the log of that, which is nearer how eyes see it.
function smaller(px, W, H) {
  const { w, h } = fieldSize(W, H);
  const n = w * h;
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
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { rgb[c][i] /= count[i] * 255; lin[c][i] /= count[i]; }
  const Y = each(n, (i) => Math.max(luma(lin[0][i], lin[1][i], lin[2][i]), 1e-5));
  return { w, h, rgb, lin, Y, lg: Y.map((v) => Math.log(Math.max(v, 0.0012))) };
}

// The room's darks. A phone lifts them or crushes them as it likes. A compact's
// come out soft by day, whatever the scene, and by flash about as dark as they
// were. Gives how much lighter or darker (in logs) to make each of 256 levels.
function darksOf(Y, m, room, day, gloom) {
  const n = Y.length;
  const back = pick(Y, (i) => !m || m[i] < 0.05);
  if (back.length < n * 0.04) return null;
  const [low, pivot] = [rank(back, 0.08), rank(back, 0.65)].map((v) => Math.max(v, 0.002));
  const wide = Math.log(low / pivot);
  if (wide > -0.3) return null;
  const gain = Math.exp(room.reduce((a, b) => a + b, 0) / n);
  const printed = (y) => lightness(luma(...printColour(stored(y), stored(y), stored(y), day).map(toLinear)));
  const to = day * 22 + (1 - day) * lightness(low) * (0.7 - 0.25 * gloom);
  let [a, b] = [1e-4, 0.5]; // the light that prints as `to`
  for (let i = 0; i < 18; i++) { const y = Math.sqrt(a * b); if (printed(y) < to) a = y; else b = y; }
  const steeper = clamp((0.8 * Math.log(a / (low * gain))) / wide, -0.4, 0.55);
  return Float32Array.from({ length: 256 }, (_, i) => clamp(steeper * Math.min(0, Math.log(Math.max(byteToLight[i], 0.0015) / pivot)), -1.3, 0.8));
}

// Skin isn't a mirror: pores break a shine up into sparkle. A smooth scatter of
// dots, -1 to 1, as coarse as `size` pixels.
const scatter = (x, y) => { let t = Math.imul(x, 374761393) + Math.imul(y, 668265263); t = Math.imul(t ^ (t >>> 13), 1274126177); return ((t ^ (t >>> 16)) >>> 0) / 2147483648 - 1; };
function dots(u, v) {
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const [a, b] = [u - i, v - j];
  const [p, q] = [a * a * (3 - 2 * a), b * b * (3 - 2 * b)];
  const top = scatter(i, j) + (scatter(i + 1, j) - scatter(i, j)) * p;
  return top + (scatter(i, j + 1) + (scatter(i + 1, j + 1) - scatter(i, j + 1)) * p - top) * q;
}
const pores = (x, y, size) => 0.65 * dots(x / size, y / size) + 0.55 * dots(x / (size * 2.3) + 31, y / (size * 2.3) + 17);

const KNEE = luminance(65); // skin brighter than this gives way, so only what really shines goes white
// Lamps, windows and bright sky keep most of their light when the room goes down.
const lamps = Float32Array.from({ length: 256 }, (_, i) => ease(0.6, 0.97, i / 255));

/**
 * Develops RGBA pixels in place. `who` is what `findPeople` in lib/people.js
 * saw, or null. `flash` is true to light people as a flash would, "real" if the
 * phone's own flash did, or false to leave the light as it was.
 */
export function develop(px, W, H, who = null, { flash = true } = {}) {
  const photo = smaller(px, W, H);
  const { w, h, rgb, Y, lg } = photo;
  const n = w * h;
  const S = Math.max(w, h);
  const them = flash && who ? peopleIn(who, photo) : null;
  const day = daylight(rgb, them?.m);
  const levels = Float32Array.from(Y);
  const black = Math.min(rank(levels, 0.004), 0.012) * 0.85; // haze, from the lens or a phone opening its shadows
  const none = new Float32Array(n);

  // The light. By day a phone's own flash hardly shows, so it's worked out then too.
  let lit = them && lightPeople(them, photo, { day, real: flash === "real" && day < 0.5, black });
  if (!lit) {
    // Nobody to light: exposed for the brightest things, and by flash at night more, most in the middle.
    const gain = Math.log(clamp(0.75 / Math.max(rank(levels, 0.985), 0.05), 0.85, flash ? 1.7 - 0.5 * day : 1.2));
    const room = each(n, (i) => {
      const corner = 0.5 * (((i % w) * 2) / w - 1) ** 2 + 0.5 * ((((i / w) | 0) * 2) / h - 1) ** 2;
      return gain + (flash ? (1 - day) * (0.12 - 0.5 * corner) : 0);
    });
    lit = { people: room, room, warm: [none, none, none], shine: none, haze: 0, gloom: 0, gloss: none, eyes: 0.05 };
  }

  // Punch: broad shapes stand out more, edges stay as they are, and skin hardly changes.
  const s = them ? them.s : none;
  const [{ a, b }] = guided(lg, [lg], w, h, Math.max(2, Math.round(S * 0.016)), 0.05);
  const soft = blur(lg, w, h, S * 0.0016);
  const punch = each(n, (i) => clamp(soft[i] - a[i] * lg[i] - b[i], -0.5, 0.5) * (0.4 - 0.3 * s[i]) * ease(0.002, 0.02, Y[i]));

  // Who's what for every pixel, as a line on the photo's own grey, so it follows every edge.
  const grey = each(n, (i) => luma(rgb[0][i], rgb[1][i], rgb[2][i]));
  const [edge] = them ? guided(grey, [them.m], w, h, Math.max(1, Math.round(S * 0.003)), 3e-4) : [{ a: none, b: none }];
  // But not so closely that light on dark strands and none on bright ones evens
  // them out: hair against grass would turn to a smudge.
  if (them) for (let i = 0; i < n; i++) {
    const most = 0.45 / (Math.max(Math.abs(lit.people[i] - lit.room[i]), 0.1) * Math.max(grey[i], 0.12));
    const a1 = clamp(edge.a[i], -most, most);
    edge.b[i] += (edge.a[i] - a1) * grey[i];
    edge.a[i] = a1;
  }

  // By day a compact leaves the sky pale: it doesn't go down with the rest, and a
  // deep blue one goes up. It's blue, or white and bright. Smooth, so clouds keep their shape.
  const skyish = each(n, (i) => {
    const [r, g, b] = [rgb[0][i], rgb[1][i], rgb[2][i]];
    const plain = 1 - ease(0.08, 0.2, Math.max(r, g, b) - Math.min(r, g, b));
    return (them ? 1 - them.m[i] : 1) * Math.max(ease(0.08, 0.2, b - r) * ease(0.3, 0.45, grey[i]), plain * ease(0.7, 0.82, grey[i]));
  });
  const [pale] = guided(grey, [blur(skyish, w, h, S * 0.01)], w, h, Math.max(2, Math.round(S * 0.012)), 2e-3);

  // Bloom: what's really bright, a lamp or the sky behind somebody's hair, spills a little.
  const m1 = them ? them.m : none;
  const darks = darksOf(Y, them?.m, lit.room, day, lit.gloom) || none;
  const bright = [0, 1, 2].map((c) => each(n, (i) => {
    const y = Y[i] * Math.exp(lit.room[i] * (1 - 0.6 * ease(0.6, 0.97, grey[i])));
    return photo.lin[c][i] * (y / Y[i]) * ease(0.5, 0.95, y) * (1 - m1[i]);
  }));
  const spill = bright.map((f) => { const [tight, loose] = [blur(f, w, h, S * 0.006), blur(f, w, h, S * 0.035)]; return each(n, (i) => 0.16 * tight[i] + (0.14 + 0.12 * day) * loose[i]); });

  crispen(px, W, H, them ? reader(weave([them.m, s], w, h), W, H) : null);
  const step = Math.round(day * 4) / 4;
  const [theirs, behind] = [printTable(step), printTable(step, true)];
  const back = reader(weave([lit.people, lit.room, ...lit.warm, lit.shine, punch, edge.a, edge.b, s, ...spill, pale.a, pale.b, lit.gloss, soft], w, h), W, H);
  const at = new Float32Array(17);
  const pore = Math.max(1.2, lit.eyes * Math.max(W, H) * 0.02);
  const out = new Float32Array(3);
  const theirsOut = new Float32Array(3);
  const outside = ease(0.4, 0.85, day); // (a painted sky at a party isn't one)
  for (let y = 0; y < H; y++) {
    back.row(y);
    for (let x = 0; x < W; x++) {
      const j = (y * W + x) * 4;
      back.at(x, at);
      const [people, room, red, green, blue, shine, more, ea, eb, skin, spillR, spillG, spillB, pa, pb, gloss, near] = at;
      const m = ease(0.06, 0.94, (ea * px[j + 3]) / 255 + eb);
      const light = px[j + 3];
      const lamp = room < 0 ? room * 0.6 * (1 - m) * lamps[light] : 0;
      const sky = outside > 0 ? outside * (1 - m) * ease(0.15, 0.85, (pa * light) / 255 + pb) : 0;
      const k = Math.exp(more + (room - lamp) * (1 - sky) + (0.26 * (1 - ease(140, 205, light)) - 0.06) * sky + (people - room) * m + (darks[light] || 0) * (1 - m) * (1 - sky));
      const under = black + lit.haze * m;
      let R = Math.max(0, byteToLight[px[j]] - under) * k * Math.exp(m * red) + spillR;
      let G = Math.max(0, byteToLight[px[j + 1]] - under) * k * Math.exp(m * green) + spillG;
      let B = Math.max(0, byteToLight[px[j + 2]] - under) * k * Math.exp(m * blue) + spillB;
      if (skin > 0.02) {
        const now = luma(R, G, B);
        if (now > KNEE) { const down = (now / KNEE) ** (-0.56 * skin); R *= down; G *= down; B *= down; }
        // Lips, ears and necks go hot in a print this strong, so they're only so red.
        G += 0.5 * skin * Math.max(0, R / 2.7 - G);
        B += 0.5 * skin * Math.max(0, R / 4.4 - B);
      }
      if (shine > 0.004) {
        const now = luma(R, G, B);
        const add = Math.min(now * Math.expm1(shine), 0.7 * Math.max(0, 1.05 - now));
        R += add * 1.02;
        G += add;
        B += add * 0.95;
      }
      if (gloss > 0.01) {
        // The photo's own texture breaks it up, and pores where the photo's too soft to have any.
        const grain = clamp(3 * (Math.log(Math.max(byteToLight[light], 0.0012)) - near), -0.4, 0.4) + 0.26 * pores(x, y, pore);
        const add = clamp(0.8 * gloss * (1 + grain), 0, 0.74) * m;
        R += Math.max(0, 1 - R) * add;
        G += Math.max(0, 1 - G) * add * 0.96;
        B += Math.max(0, 1 - B) * add * 0.89;
      }
      const [r, g, b] = [stored(R), stored(G), stored(B)];
      if (m < 0.998) print(behind, r, g, b, out);
      if (m > 0.002) {
        print(theirs, r, g, b, theirsOut);
        for (let c = 0; c < 3; c++) out[c] = m < 0.998 ? out[c] + (theirsOut[c] - out[c]) * m : theirsOut[c];
      }
      px[j] = out[0] * 255;
      px[j + 1] = out[1] * 255;
      px[j + 2] = out[2] * 255;
      px[j + 3] = 255;
    }
  }
}
