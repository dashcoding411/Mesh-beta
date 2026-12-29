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
import { byteToLight, hueOf, lightness, luma, luminance, nearHue, print, printTable, stored, toLinear, toOklab } from "./filmColour";
import { blur, clamp, each, ease, guided, rank, reader, weave } from "./filters";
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
    lit = { people: room, room, warm: [none, none, none], shine: none, haze: 0 };
  }

  // Punch: broad shapes stand out more, edges stay as they are, and skin hardly changes.
  const s = them ? them.s : none;
  const [{ a, b }] = guided(lg, [lg], w, h, Math.max(2, Math.round(S * 0.016)), 0.05);
  const soft = blur(lg, w, h, S * 0.0016);
  const punch = each(n, (i) => clamp(soft[i] - a[i] * lg[i] - b[i], -0.5, 0.5) * (0.4 - 0.3 * s[i]) * ease(0.002, 0.02, Y[i]));

  // Who's what for every pixel, as a line on the photo's own grey, so it follows every edge.
  const grey = each(n, (i) => luma(rgb[0][i], rgb[1][i], rgb[2][i]));
  const [edge] = them ? guided(grey, [them.m], w, h, Math.max(1, Math.round(S * 0.003)), 3e-4) : [{ a: none, b: none }];

  crispen(px, W, H, them ? reader(weave([them.m, s], w, h), W, H) : null);
  const table = printTable(Math.round(day * 4) / 4);
  const back = reader(weave([lit.people, lit.room, ...lit.warm, lit.shine, punch, edge.a, edge.b, s], w, h), W, H);
  const at = new Float32Array(10);
  const out = new Float32Array(3);
  for (let y = 0; y < H; y++) {
    back.row(y);
    for (let x = 0; x < W; x++) {
      const j = (y * W + x) * 4;
      back.at(x, at);
      const [people, room, red, green, blue, shine, more, ea, eb, skin] = at;
      const m = ease(0.06, 0.94, (ea * px[j + 3]) / 255 + eb);
      const lamp = room < 0 ? room * 0.75 * (1 - m) * lamps[px[j + 3]] : 0;
      const k = Math.exp(more + room - lamp + (people - room) * m);
      const under = black + lit.haze * m;
      let R = Math.max(0, byteToLight[px[j]] - under) * k * Math.exp(m * red);
      let G = Math.max(0, byteToLight[px[j + 1]] - under) * k * Math.exp(m * green);
      let B = Math.max(0, byteToLight[px[j + 2]] - under) * k * Math.exp(m * blue);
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
      print(table, stored(R), stored(G), stored(B), out);
      px[j] = out[0] * 255;
      px[j + 1] = out[1] * 255;
      px[j + 2] = out[2] * 255;
      px[j + 3] = 255;
    }
  }
}
