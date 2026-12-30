// The Rolls look: a photo from a compact camera with its flash on. Golden, lit
// skin with a small crisp shine to it, real blacks, and a room that falls away
// behind in rich film colours.
//
// It's done in three parts, each going by numbers measured on before-and-after
// pairs of the look, lined up pixel for pixel:
// - the room. What the look does to it is nearly all colour, one recipe for a
//   whole photo that depends on the kind of scene (lib/scene.js);
// - people. They're given a flash's worth of light, skin and all
//   (lib/flashPeople.js), and printed to match (lib/filmColour.js);
// - the shine a flash leaves on skin and in eyes (lib/flashShine.js).
// The photo's cleaned and made crisp first (lib/detail.js). People are only
// found, never drawn: lib/people.js says where they are, and everything from
// there is arithmetic on the camera's own pixels.
//
// The light is worked out on a small copy of the photo, then every pixel is
// done on its own. Only arrays in and out: lib/digicam.js has the canvas side,
// and lib/flashWorker.js runs this off the main thread.

import { crispen } from "./detail";
import { byteToLight, fromLab, hairTable, luma, luminance, print, printTable, skinTable, stored, toLab, toLinear, toSrgb, USUAL } from "./filmColour";
import { blur, clamp, each, ease, guided, near, rank, reader, weave } from "./filters";
import { lightPeople, peopleIn } from "./flashPeople";
import { dots, glints } from "./flashShine";
import { fieldSize } from "./outline";
import { lookBehind, mixFor, roomTable } from "./scene";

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
  return { w, h, rgb, lin, Y, lg: Y.map(logOf) };
}
const DIMMEST = 0.0012; // darker than this it's only noise
const logOf = (y) => Math.log(Math.max(y, DIMMEST));
const logs = Float32Array.from({ length: 256 }, (_, i) => logOf(byteToLight[i]));

// On a wall right behind them, a flash throws a hard shadow of them just to one
// side. How far that is, and how dark, is measured in the look. Gives how much of
// each pixel is in it. There's no telling how far off a busy background is, so
// it's only for a plain wall, indoors, that isn't a window, a lamp or a sunset.
function shadowOf(m, { w, h, lg, lin }, day) {
  const n = w * h;
  const S = Math.max(w, h);
  const [dx, dy] = [Math.round(S * 0.017), Math.round(S * 0.005)];
  const moved = each(n, (i) => { const [x, y] = [(i % w) + dx, ((i / w) | 0) - dy]; return x < w && y >= 0 ? m[y * w + x] : 0; });
  const cast = blur(moved, w, h, S * 0.0022);
  const wall = each(n, (i) => 1 - ease(0.005, 0.05, m[i]) + 1e-4);
  const [light, wide] = [0.0016, 0.012].map((k) => near(lg, wall, w, h, S * k));
  const rough = near(each(n, (i) => Math.abs(light[i] - wide[i])), wall, w, h, S * 0.02);
  const indoors = 1 - ease(0.25, 0.5, day);
  const colour = lin.map((f) => near(f, wall, w, h, S * 0.012));
  return each(n, (i) => {
    if (cast[i] < 0.004) return 0;
    const [L, a, b] = toLab(...colour.map((f) => f[i]));
    const sky = ease(52, 66, L) * ease(16, 27, Math.hypot(a, b)); // a sunset's as smooth as a wall, but no wall's so bright and so orange
    return indoors * cast[i] * (1 - ease(0.05, 0.13, rough[i])) * (1 - ease(-0.6, -0.15, wide[i])) * (1 - sky);
  });
}
const [SHADOW, DRAB, WISPS] = [20, 21, 22]; // where in `maps` these are
const BROWN = [1.2, 0.965, 0.78]; // dark hair in white light, for how bright it is
const IN_SHADOW = 0.62; // how much of the light on a wall is the flash's

// With nobody to light, the whole photo's printed one way: by flash at night the
// middle of it is lit and the corners fall off, and with the flash off it's film
// and nothing else.
function developRoom(px, W, H, photo, flash) {
  const { w, h, rgb, Y } = photo;
  const scene = lookBehind(rgb, null);
  const step = Math.round(scene.day * 4) / 4;
  const table = flash ? roomTable(scene) : printTable(step);
  const gain = flash ? 0 : Math.log(clamp(0.75 / Math.max(rank(Float32Array.from(Y), 0.985), 0.05), 0.85, 1.2));
  const lamp = flash === true ? (1 - ease(0.3, 0.7, scene.day)) * (1 - 0.85 * ease(48, 70, scene.mid)) : 0;
  crispen(px, W, H, null);
  const out = new Float32Array(3);
  for (let y = 0, j = 0; y < H; y++) for (let x = 0; x < W; x++, j += 4) {
    const corner = 0.5 * ((x * 2) / W - 1) ** 2 + 0.5 * ((y * 2) / H - 1) ** 2;
    const k = Math.exp(gain + lamp * (0.75 - 1.1 * corner));
    print(table, stored(byteToLight[px[j]] * k), stored(byteToLight[px[j + 1]] * k), stored(byteToLight[px[j + 2]] * k), out);
    for (let c = 0; c < 3; c++) px[j + c] = out[c] * 255;
    px[j + 3] = 255;
  }
  return { w, h };
}

/**
 * Develops RGBA pixels in place. `who` is what `findPeople` in lib/people.js
 * saw, or null. `flash` is true to light people as a flash would, "real" if the
 * phone's own flash did, or false to leave the light as it was.
 */
export function develop(px, W, H, who = null, { flash = true } = {}) {
  const photo = smaller(px, W, H);
  const { w, h, rgb, lin, Y, lg } = photo;
  const n = w * h;
  const S = Math.max(w, h);
  const them = flash && who ? peopleIn(who, photo) : null;
  const scene = them && lookBehind(rgb, them.m);
  const black = Math.min(rank(Float32Array.from(Y), 0.004), 0.012) * 0.85; // haze, from the lens or a phone opening its shadows
  // By day a phone's own flash hardly shows, so it's worked out then too.
  const lit = them && lightPeople(them, photo, { day: scene.day, real: flash === "real" && scene.day < 0.5, black });
  if (!lit) return void developRoom(px, W, H, photo, flash);

  lit.print.light -= 5 * mixFor(scene, lit.was).nightOut; // a night out stays moody
  const { m, s, hair, skin, rest } = them;
  const shadow = flash === true ? shadowOf(m, photo, scene.day) : null;
  const [room, onSkin, onHair, onCloth] = [roomTable(scene, lit.was), skinTable(lit.print), hairTable(), printTable(Math.round(scene.day * 4) / 4, false)];

  // What a spot on somebody comes out as, into `out`. `now` is how light it is (a
  // log) and `v` what each of `maps`, below, says there.
  const [a, b, c] = [0, 1, 2].map(() => new Float32Array(3));
  const [veil, onFaces] = [0.7 * black + lit.haze, 0.2 * black + 0.8 * lit.haze]; // the grey over dark photos, which a flash cuts through
  const skinLight = luminance(lit.was);
  const unveiled = skinLight / Math.max(skinLight - onFaces, skinLight * 0.5);
  const theirs = (R, G, B, now, v, sparkle, out) => {
    const [, , skinHere, hairHere, lift, tr, tg, tb, plain, about, crisp, face, others, wr, wg, wb, strands, gloss, softly, punchy] = v;
    const cloth = 1 - skinHere - hairHere;
    for (let q = 0; q < 3; q++) out[q] = 0;
    if (skinHere > 0.004) {
      const off = now - about;
      // The photo's own texture breaks the shine up, and pores where it's too soft to have any.
      const shine = gloss > 0.004 ? clamp(gloss * clamp(1 + 2.5 * (now - softly) + 0.3 * sparkle, 0.4, 1.6), 0, 0.95) : 0;
      const e = lift + clamp(off * (crisp - (off < 0 ? lit.fill * face * (1 + crisp) : 0)), -0.7, 0.9) + sparkle * 0.03 + SHINE * shine;
      print(onSkin, stored(Math.max(0, R - onFaces) * unveiled * Math.exp(e + tr)), stored(Math.max(0, G - onFaces) * unveiled * Math.exp(e + tg)), stored(Math.max(0, B - onFaces) * unveiled * Math.exp(e + tb)), a);
      if (face < 0.98) {
        // Arms and shoulders come out richer than faces, most of all in shade, and on fair people.
        const grey = luma(a[0], a[1], a[2]);
        const rich = (1 - face) * lit.tan * (0.13 + 0.16 * ease(0.46, 0.34, grey)) - 0.03 * (1 - face);
        for (let q = 0; q < 3; q++) a[q] = clamp(a[q] + (a[q] - grey) * rich + (1 - face) * lit.tan * GOLDEN[q]);
      }
      // Brows and beards are a soft black, not dark skin. Lips are dark too, but redder than skin is.
      let dark = ease(-0.5, -1.5, now - plain) * face * lit.brown;
      if (dark > 0.01) {
        dark *= 1 - ease(0.05, 0.22, Math.log(Math.max(R, 1e-3) / Math.max(G, 1e-3)) + tr - tg - REDNESS);
        const grey = luma(a[0], a[1], a[2]);
        const cold = 0.35 + 0.6 * ease(0, 0.12, a[2] - a[0]); // (a curl with a stage light on it is blue)
        for (let q = 0; q < 3; q++) a[q] = (a[q] + (grey * SOFT_BLACK[q] - a[q]) * cold * dark) * (1 - 0.18 * dark);
      }
      if (shine > 0.5) for (let q = 0; q < 3; q++) { const l = toLinear(a[q]); a[q] = toSrgb(l + (1 - l) * (shine - 0.5) * GLINT[q]); }
      for (let q = 0; q < 3; q++) out[q] += skinHere * a[q];
    }
    if (hairHere > 0.004) {
      const d = now - strands;
      const k = Math.exp(others + clamp(0.4 * d, -1, 0.9));
      print(onHair, stored(R * k * Math.exp(wr)), stored(G * k * Math.exp(wg)), stored(B * k * Math.exp(wb)), b);
      for (let q = 0; q < 3; q++) out[q] += hairHere * b[q];
    }
    if (cloth > 0.004) {
      const k = Math.exp(others + punchy);
      let [r1, g1, b1] = [Math.max(0, R - veil) * k * Math.exp(wr), Math.max(0, G - veil) * k * Math.exp(wg), Math.max(0, B - veil) * k * Math.exp(wb)];
      const drab = v[DRAB] / cloth;
      if (drab > 0.004) { const y = luma(r1, g1, b1); r1 += (y * BROWN[0] - r1) * drab; g1 += (y * BROWN[1] - g1) * drab; b1 += (y * BROWN[2] - b1) * drab; }
      print(onCloth, stored(r1), stored(g1), stored(b1), c);
      for (let q = 0; q < 3; q++) out[q] += cloth * c[q];
    }
  };

  // Punch, for clothes and dark hair: broad shapes stand out more, edges stay as they are.
  const [g] = guided(lg, [lg], w, h, Math.max(2, Math.round(S * 0.016)), 0.05);
  const soft = blur(lg, w, h, S * 0.0016);
  const punch = each(n, (i) => clamp(soft[i] - g.a[i] * lg[i] - g.b[i], -0.5, 0.5) * 0.4 * ease(0.002, 0.02, Y[i]));
  const all = each(n, (i) => skin[i] + hair[i] + rest[i] + 1e-3);
  const maps = [null, null, each(n, (i) => clamp(skin[i] / all[i])), lit.fair, lit.lift, ...lit.tint, lit.plain, lit.about, lit.crisp, lit.onFace, lit.others, ...lit.warm, lit.strands, lit.gloss, soft, punch];

  // Who's what for every pixel, as a line on the photo's own grey, so it follows every edge.
  const grey = each(n, (i) => luma(rgb[0][i], rgb[1][i], rgb[2][i]));
  const [edge] = guided(grey, [m], w, h, Math.max(1, Math.round(S * 0.003)), 3e-4);
  // But not so closely that light on dark strands and none on bright ones evens
  // them out: hair against grass would turn to a smudge.
  const [v, person, wall] = [new Float32Array(maps.length + 3), new Float32Array(3), new Float32Array(3)];
  for (let i = 0; i < n; i++) {
    if (m[i] < 0.01 || m[i] > 0.995) continue;
    for (let q = 2; q < maps.length; q++) v[q] = maps[q][i];
    v[DRAB] = lit.drab[i];
    theirs(lin[0][i], lin[1][i], lin[2][i], lg[i], v, 0, person);
    print(room, rgb[0][i], rgb[1][i], rgb[2][i], wall);
    const apart = Math.abs(logOf(luma(...person.map(toLinear))) - logOf(luma(...wall.map(toLinear))));
    const most = 0.45 / (Math.max(apart, 0.1) * Math.max(grey[i], 0.12));
    const slope = clamp(edge.a[i], -most, most);
    edge.b[i] += (edge.a[i] - slope) * grey[i];
    edge.a[i] = slope;
  }
  [maps[0], maps[1]] = [edge.a, edge.b];

  // Right at their edge a pixel's part them and part wall, and each is to be
  // printed its own way: so what colour they are there, and what colour the wall is.
  const [inside, outside] = [each(n, (i) => ease(0.9, 0.99, m[i])), each(n, (i) => 1 - ease(0.01, 0.1, m[i]))];
  const rims = [inside, outside].flatMap((weight) => { const under = blur(weight, w, h, S * 0.015); return [...rgb.map((f) => near(f, weight, w, h, S * 0.015, under)), under]; });
  const wisps = each(n, (i) => (hair[i] / all[i]) * ease(0.008, 0.08, rims[7][i])); // hair near enough the outline to see the wall through
  maps.push(shadow || new Float32Array(n), lit.drab, wisps);

  const { soft: softness } = crispen(px, W, H, reader(weave([m, s], w, h), W, H), lit.push);
  const back = reader(weave(maps, w, h), W, H);
  const rim = reader(weave(rims, w, h), W, H);
  const [r, them1, wall1] = [new Float32Array(8), new Float32Array(3), new Float32Array(3)];
  const k = W / w;
  const pore = Math.max(1.1, Math.max(0, ...lit.faces.map((f) => f.d)) * k * 0.013 || S * k * 0.0016);
  const pores = 1 - 0.75 * ease(0.7, 1, softness[0]); // a crisp photo has its own
  const dot = flash === true ? glints(lit.faces, (x, y) => logs[px[(y * W + x) * 4 + 3]], W, H, k) : [];
  const out = new Float32Array(3);
  for (let y = 0; y < H; y++) {
    back.row(y);
    for (let x = 0; x < W; x++) {
      const j = (y * W + x) * 4;
      back.at(x, v);
      const light = px[j + 3];
      const mine = ease(0.06, 0.94, (v[0] * light) / 255 + v[1]);
      let [R, G, B] = [px[j] / 255, px[j + 1] / 255, px[j + 2] / 255];
      [wall1[0], wall1[1], wall1[2]] = [R, G, B];
      let now = logs[light];
      let through = 0; // how much of a wisp is the wall behind it
      if (mine > 0.02 && (mine < 0.98 || v[WISPS] > 0.02)) {
        rim.row(y);
        rim.at(x, r);
        const known = ease(0.008, 0.08, Math.min(r[3], r[7]));
        const [hers, its] = [luma(r[0], r[1], r[2]), luma(r[4], r[5], r[6])];
        const plain = 1 - ease(0.12, 0.24, (Math.max(r[4], r[5], r[6]) - Math.min(r[4], r[5], r[6])) / Math.max(r[4], r[5], r[6], 0.05)); // a pale wall, not grass or sky
        through = v[WISPS] * known * plain * (1 - v[3]) * ease(0.15, 0.35, its - hers) * ease(0.2, 0.75, (luma(R, G, B) - hers) / Math.max(its - hers, 0.05));
        if (mine < 0.98 && known > 0) {
          const [sure, other] = [ease(0.15, 0.75, mine), ease(0.15, 0.75, 1 - mine)];
          for (let q = 0; q < 3; q++) {
            const seen = px[j + q] / 255;
            const is = clamp((seen - (1 - mine) * r[4 + q]) / mine, 0.55 * r[q], 1.5 * r[q] + 0.03);
            them1[q] = r[q] + (is - r[q]) * sure;
            const was = clamp((seen - mine * them1[q]) / (1 - mine), 0.6 * r[4 + q], 1.4 * r[4 + q] + 0.03);
            wall1[q] = seen + (r[4 + q] + (was - r[4 + q]) * other - seen) * known;
            them1[q] = seen + (them1[q] - seen) * known;
          }
          [R, G, B] = them1;
          now = logOf(toLinear(luma(R, G, B)));
        }
      }
      if (mine < 0.998) {
        const dim = v[SHADOW] > 0.004 ? 1 - IN_SHADOW * v[SHADOW] : 1;
        if (dim < 1) for (let q = 0; q < 3; q++) wall1[q] = toSrgb(toLinear(wall1[q]) * dim);
        print(room, wall1[0], wall1[1], wall1[2], out);
      }
      if (mine > 0.002) {
        const sparkle = v[2] > 0.1 ? pores * (0.6 * dots(x / pore, y / pore) + 0.5 * dots(x / (pore * 2.2) + 31, y / (pore * 2.2) + 17)) : 0;
        theirs(toLinear(R), toLinear(G), toLinear(B), now, v, sparkle, person);
        if (through > 0.01) {
          // Dark curls with a pale wall showing through them take the wall's colour, not a grey between the two.
          print(room, r[4], r[5], r[6], c);
          const k1 = luma(person[0], person[1], person[2]) / Math.max(luma(c[0], c[1], c[2]), 0.02);
          for (let q = 0; q < 3; q++) person[q] += (Math.min(1, c[q] * k1) - person[q]) * through;
        }
        for (let q = 0; q < 3; q++) out[q] = mine < 0.998 ? out[q] + (person[q] - out[q]) * mine : person[q];
      }
      for (let q = 0; q < 3; q++) px[j + q] = out[q] * 255;
      px[j + 3] = 255;
    }
  }

  // The flash in their eyes.
  for (const { x, y, r, sure } of dot) for (let Yy = Math.max(0, Math.floor(y - 3 * r)); Yy <= Math.min(H - 1, y + 3 * r); Yy++) for (let X = Math.max(0, Math.floor(x - 3 * r)); X <= Math.min(W - 1, x + 3 * r); X++) {
    const add = 0.62 * sure * Math.exp(-((((X - x) ** 2 + (Yy - y) ** 2) / r ** 2) ** 1.5));
    if (add < 0.004) continue;
    const j = (Yy * W + X) * 4;
    for (let q = 0; q < 3; q++) { const l = toLinear(px[j + q] / 255); px[j + q] = toSrgb(l + (1 - l) * add) * 255; }
  }
}
const SHINE = 1.9; // how much more light, in logs, skin gives back where it mirrors the flash
const GLINT = [1, 0.965, 0.9]; // the very middle of which is white
const GOLDEN = [-0.003, 0.004, -0.009]; // and arms a little more golden
const SOFT_BLACK = [1.08, 0.99, 0.9];
const REDNESS = (([r, g]) => Math.log(r / g))(fromLab(...USUAL)); // how much redder than green usual skin is, once it's put where the print wants it
