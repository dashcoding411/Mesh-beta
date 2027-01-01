// The Rolls look: a photo from a compact camera with its flash on. Golden, lit
// skin with a small crisp shine to it, real blacks, and a room that falls away
// behind in rich film colours.
//
// It's done in three parts, each going by numbers measured on before-and-after
// pairs of the look, lined up pixel for pixel:
// - the room. What the look does to it is nearly all colour, one recipe for a
//   whole photo that depends on the kind of scene (scene.js);
// - people. They're given a flash's worth of light, skin and all
//   (flashPeople.js), and printed to match (filmColour.js);
// - the shine a flash leaves on skin and in eyes (flashShine.js).
// The photo's cleaned and made crisp first (detail.js). People are only
// found, never drawn: people.js says where they are, and everything from
// there is arithmetic on the camera's own pixels.
//
// The light is worked out on a small copy of the photo, then every pixel is
// done on its own. Only arrays in and out: digicam.js, a folder up, has the
// canvas side.

import { crispen } from "./detail";
import { byteToLight, lightness, luma, luminance, personTable, print, printTable, stored, toLab, toLinear, toSrgb } from "./filmColour";
import { blur, clamp, each, ease, guided, near, nearAll, rank, reader, weave } from "./filters";
import { lightPeople, peopleIn } from "./flashPeople";
import { dots, glints } from "./flashShine";
import { fieldSize } from "./outline";
import { lookBehind, roomTable } from "./scene";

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
const LIGHT = Float32Array.from({ length: 4097 }, (_, i) => toLinear(i / 4096));
const lightOf = (v) => LIGHT[v <= 0 ? 0 : v >= 1 ? 4096 : (v * 4096 + 0.5) | 0]; // `toLinear`, looked up, as there are millions to do

// On a wall right behind them, a flash throws a hard shadow of them just to one
// side. How far that is, and how dark, is measured in the look. Gives how much of
// each pixel is in it. There's no telling how far off a busy background is, so
// it's only for a plain wall, indoors, that isn't a window, a lamp or a sunset.
function shadowOf(m, { w, h, lg, lin }, indoors) {
  const n = w * h;
  const S = Math.max(w, h);
  const [dx, dy] = [Math.round(S * 0.017), Math.round(S * 0.005)];
  const moved = each(n, (i) => { const [x, y] = [(i % w) + dx, ((i / w) | 0) - dy]; return x < w && y >= 0 ? m[y * w + x] : 0; });
  const cast = blur(moved, w, h, S * 0.0022);
  const wall = each(n, (i) => 1 - ease(0.005, 0.05, m[i]) + 1e-4);
  const [light, wide] = [0.0016, 0.012].map((k) => near(lg, wall, w, h, S * k));
  // (Squared, so the thin wires of a fence count for as much as they stand out.)
  const rough = near(each(n, (i) => (light[i] - wide[i]) ** 2), wall, w, h, S * 0.02);
  const colour = lin.map((f) => near(f, wall, w, h, S * 0.012));
  const plain = each(n, (i) => {
    if (cast[i] < 0.004) return 0;
    const [L, a, b] = toLab(...colour.map((f) => f[i]));
    const sky = ease(52, 66, L) * ease(16, 27, Math.hypot(a, b)); // a sunset's as smooth as a wall, but no wall's so bright and so orange
    return (1 - ease(0.12, 0.22, Math.sqrt(rough[i]))) * (1 - ease(-0.6, -0.15, wide[i])) * (1 - sky);
  });
  // A wall's plain for a good way along. Where only a bit here and there is, a shadow would be a smudge.
  const along = near(plain, each(n, (i) => cast[i] * wall[i] + 1e-6), w, h, S * 0.05);
  return each(n, (i) => indoors * cast[i] * plain[i] * ease(0.45, 0.7, along[i]));
}
// A flash is on people, not on the room, so they stand out from it: what's right behind them comes out a good deal darker than their skin does,
// and the further from them, the less of it gets there. Gives how much light each bit of the room's left with, for a room that `table` prints.
function fallOff(m, { w, h, rgb }, table, { day }, mix, skin) {
  const n = w * h;
  const S = Math.max(w, h);
  const close = blur(m, w, h, S * 0.13);
  const out = new Float32Array(3);
  const beside = [];
  for (let i = 0; i < n; i += 7) {
    if (m[i] > 0.02 || close[i] < 0.06) continue;
    print(table, rgb[0][i], rgb[1][i], rgb[2][i], out);
    beside.push(lightness(luma(...out.map(toLinear))));
  }
  if (beside.length < 30) return null;
  const is = rank(Float32Array.from(beside), 0.5);
  const to = skin - 13 + 15 * day; // (by day the sun's on everything, and a flash is only some of the light)
  const open = mix.dusk + mix.intoSun; // (a sunset's the light, not the room)
  const drop = is > to ? (1 - open) * clamp(Math.log(luminance(to) / luminance(is)), -0.62, 0) : 0;
  const fades = 0.36 * (1 - day) * (1 - open) * ease(14, 34, is);
  return close.map((v) => Math.exp(drop - fades * (1 - ease(0.01, 0.3, v))));
}
// How far along from one colour in `r` (at `from`) to another (at `to`) a pixel is,
// how far apart those are, and how far off the line between them it is, into `out`.
function between(px, j, r, to, from, out) {
  let [dot, apart, long] = [0, 0, 0];
  for (let q = 0; q < 3; q++) { const d = r[to + q] - r[from + q]; const v = px[j + q] / 255 - r[from + q]; dot += v * d; apart += d * d; long += v * v; }
  apart = Math.max(apart, 1e-4);
  out[0] = dot / apart;
  out[1] = Math.sqrt(apart);
  out[2] = Math.sqrt(Math.max(0, long - (dot * dot) / apart) / apart);
}
// How light the near side of somebody's outline is (`from` 0), or the wall by it (4), as a log.
const rimLight = (rims, from, i) => logOf(toLinear(luma(rims[from][i], rims[from + 1][i], rims[from + 2][i])));
// Where in `maps` each is (what light people get is red, green and blue, for skin, hair and clothes).
const [SKIN, HAIRS, CAST, MORE, ABOUT, GLOSS, GLOW, GOLDEN, AROUND, SHADOW, WISPS, BRINK, FALL, THIN] = [2, 3, 4, 13, 16, 19, 20, 21, 22, 23, 24, 25, 26, 27];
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
 * Develops RGBA pixels in place. `who` is what `findPeople` in people.js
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
  const real = flash === "real" && scene?.day < 0.5;
  const lit = them && lightPeople(them, photo, { scene, real });
  if (!lit) return void developRoom(px, W, H, photo, flash);

  const { m, s, hair, skin, rest } = them;
  const shadow = flash === true ? shadowOf(m, photo, (lit.mix.wall + lit.mix.room) * (1 - ease(0.35, 0.6, scene.day))) : null;
  const room = roomTable(scene, lit.was);
  const fall = real ? null : fallOff(m, photo, room, scene, lit.mix, lit.to);
  const [onSkin, onHair, onCloth] = [personTable(lit.rich, null, lit.deep), ["black", "golden"].map((kind) => personTable(lit.rich, kind, 0, lit.blueLit)), printTable(Math.round(scene.day * 4) / 4, false)];

  // What a spot on somebody comes out as, into `out`: `v` is what each of `maps`, below, says there.
  const a = new Float32Array(3);
  const glint = [1, 0.97 - 0.07 * lit.deep, 0.93 - 0.24 * lit.deep]; // the flash's own colour, a little warmer off brown skin
  const veil = 0.6 * black; // the grey over dark photos, which a flash cuts through
  const theirs = (R, G, B, v, sparkle, out) => {
    const cloth = Math.max(0, 1 - v[SKIN] - v[HAIRS]);
    const [r, g, b] = [Math.max(0, R - veil), Math.max(0, G - veil), Math.max(0, B - veil)];
    out[0] = out[1] = out[2] = 0;
    const y = luma(r, g, b);
    const add = (share, table, which, extra = 1, less = 0) => {
      // A flash adds light, so what's far brighter already than the rest of it, like sun round the edge of somebody's hair, hardly gets any more.
      const more = v[MORE + which];
      const k = more > 1 ? 1 + (more - 1) * (1.328 / (1 + (y / (1.25 * v[ABOUT + which])) ** 5)) ** 0.2 : more;
      const at = CAST + 3 * which;
      // (Nor does black lace on a white top, which is black because it gives hardly any light back.)
      const dark = which === 2 ? 0.75 * (1 - ease(-2.4, -0.8, Math.log(Math.max(y, 1e-5) / v[ABOUT + 2]))) : 0;
      const k1 = (k > 1 ? k ** (1 - Math.max(less, dark)) : k) * extra;
      let [r1, g1, b1] = [r * k1 * v[at], g * k1 * v[at + 1], b * k1 * v[at + 2]];
      // Once a blue or purple light's gone, so is what was mirroring it: skin isn't blue even where it shines, and something nearly
      // white is white. Nor can white have been yellow or green: it's only as yellow as it's red. (Not something plainly orange,
      // which had next to no blue in it even then.)
      const gone = ease(0.75, 0.5, v[at + 2]);
      if (gone > 0) {
        const y1 = Math.max(luma(r1, g1, b1), 1e-5);
        const most = y1 * Math.max(r1 / y1, 1) ** -1.4 * 0.95;
        const cool = b1 / y1 - 0.86;
        if (b1 < most) b1 += (most - b1) * gone * ease(0.3, 0.75, b / Math.max(y, 1e-5));
        else if (which === 0 && cool > 0) { b1 -= y1 * cool * 0.85 * gone; r1 += Math.max(0, 1.12 * y1 - r1) * gone * ease(0, 0.15, cool); }
        if (which === 2) {
          const white = 0.75 * gone * ease(0.2, 0.45, y1) * (1 - ease(0.3, 0.7, Math.max(Math.abs(r1 / y1 - 1), Math.abs(b1 / y1 - 1))));
          r1 += (1.02 * y1 - r1) * white;
          b1 += (0.93 * y1 - b1) * white;
        }
        g1 = Math.max(0, (y1 - 0.2126 * r1 - 0.0722 * b1) / 0.7152);
      }
      // (A red petal that's as red as it goes only turns pink if it's lit any more.)
      const top = Math.max(r1, g1, b1);
      if (which === 2 && top > 0.8) { const k3 = 1 - (1 - (0.8 + 0.15 * (1 - Math.exp((0.8 - top) / 0.15))) / top) * ease(0.5, 0.85, 1 - Math.min(r1, g1, b1) / top); r1 *= k3; g1 *= k3; b1 *= k3; }
      print(table, stored(r1), stored(g1), stored(b1), a);
      for (let q = 0; q < 3; q++) out[q] += share * a[q];
    };
    if (v[SKIN] > 0.004) {
      // What skin mirrors of the flash is as white as the flash is, and golden round the edges of that.
      const shine = v[GLOSS] > 0.01 ? clamp(v[GLOSS] * (1 + 0.3 * sparkle), 0, 1) : 0;
      // A beard, brows and lashes are hair: black ones give next to none of a flash back, and aren't the colour of skin.
      // (Shade on skin is as golden as skin is, or more.)
      const shade = lit.gold > 0.4 ? ease(0.7, 1.15, Math.log(Math.max(r, 1e-4) / Math.max(b, 1e-4)) / lit.gold) : 0;
      const beard = 0.75 * (1 - ease(-2.3, -0.75, Math.log(Math.max(y, 1e-5) / v[AROUND]))) * (1 - lit.blonde) * (1 - shade);
      if (beard < 0.99) add(v[SKIN] * (1 - beard), onSkin, 0, 1 + 0.5 * shine);
      if (beard > 0.01) add(v[SKIN] * beard, onHair[0], 0, 1, 0.4);
      const white = shine * (0.2 + 0.75 * shine) + v[GLOW];
      if (white > 0.003) for (let q = 0; q < 3; q++) { const l = lightOf(out[q] / v[SKIN]); out[q] = v[SKIN] * toSrgb(l + Math.max(0, 1 - l) * white * glint[q] ** (1 + 1.5 * lit.deep * (1 - shine) ** 2)); }
    }
    if (v[HAIRS] > 0.004) { const fair = clamp(v[GOLDEN] / v[HAIRS]); const more = clamp(Math.max(y, 1e-5) / v[ABOUT + 1], 0.15, 4) ** lit.livelier; if (fair < 0.98) add(v[HAIRS] * (1 - fair), onHair[0], 1, more); if (fair > 0.02) add(v[HAIRS] * fair, onHair[1], 1, more); }
    if (cloth > 0.004) add(cloth, onCloth, 2);
  };

  const all = each(n, (i) => skin[i] + hair[i] + rest[i] + 1e-3);
  const maps = [null, null, each(n, (i) => clamp(skin[i] / all[i])), each(n, (i) => clamp(hair[i] / all[i])), ...lit.cast, ...lit.more, ...lit.about, lit.gloss, lit.glow, lit.golden, lit.around];

  // Who's what for every pixel, as a line on the photo's own grey, so it follows every edge.
  const grey = each(n, (i) => luma(rgb[0][i], rgb[1][i], rgb[2][i]));
  const [edge] = guided(grey, [m], w, h, Math.max(1, Math.round(S * 0.003)), 3e-4);
  // But not so closely that light on dark strands and none on bright ones evens
  // them out: hair against grass would turn to a smudge.
  const [v, person, wall] = [new Float32Array(maps.length + 5), new Float32Array(3), new Float32Array(3)];
  for (let i = 0; i < n; i++) {
    if (m[i] < 0.01 || m[i] > 0.995) continue;
    for (let q = 2; q < maps.length; q++) v[q] = maps[q][i];
    theirs(lin[0][i], lin[1][i], lin[2][i], v, 0, person);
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
  // Dark curls thin out, and what's behind shows through them: a pixel there's part
  // black hair and part wall or sky, not grey hair. So how black the hair is, what's
  // behind it, and how likely that is to be seen through it.
  const wallNear = each(n, (i) => outside[i] + 1e-5);
  const [closeBy, further] = [0.012, 0.035].map((k) => { const under = blur(wallNear, w, h, S * k); return { under, maps: rgb.map((f) => near(f, wallNear, w, h, S * k, under)) }; });
  const reachable = closeBy.under.map((v) => ease(0.01, 0.08, v));
  const beyond = closeBy.maps.map((f, c) => each(n, (i) => further.maps[c][i] + (f[i] - further.maps[c][i]) * reachable[i]));
  const black1 = each(n, (i) => (hair[i] * m[i] + 1e-5) / (0.01 + Y[i]));
  const strand = nearAll(rgb, black1, w, h, S * 0.03);
  // Loose curls go in as far as they're big.
  const loose2 = clamp(0.3 * Math.max(0, ...lit.faces.map((q) => q.d)), S * 0.016, S * 0.036);
  const [besideWall, besideSky] = [loose2, S * 0.034].map((far) => blur(outside, w, h, far));
  const beyondLight = each(n, (i) => logOf(toLinear(luma(beyond[0][i], beyond[1][i], beyond[2][i]))));
  const apart1 = each(n, (i) => Math.abs(lg[i] - beyondLight[i]));
  const [uneven1, uneven2] = [0.012, 0.035].map((k) => near(apart1, wallNear, w, h, S * k));
  const wisps = each(n, (i) => {
    const share = clamp((1.6 * hair[i]) / all[i]);
    if (share < 0.02 || besideSky[i] < 0.01) return 0;
    const [r, g, b] = beyond.map((f) => f[i]);
    const [most, its, hers] = [Math.max(r, g, b), luma(r, g, b), luma(...strand.map((f) => f[i]))];
    const colourful = ease(0.14, 0.28, (most - Math.min(r, g, b)) / Math.max(most, 0.05));
    const uneven = uneven2[i] + (uneven1[i] - uneven2[i]) * reachable[i];
    // Against a white wall a glint on a curl looks just like the wall, so only near its edge. Sky's another colour, so further in.
    const near1 = ease(0.012, 0.1, besideWall[i]) * (1 - colourful) + ease(0.01, 0.06, besideSky[i]) * colourful;
    return share * (1 - lit.fair[i]) * (1 - ease(0.1, 0.24, uneven)) * (1 - ease(0.16, 0.28, hers)) * ease(0.15, 0.32, its - hers) * near1;
  });
  // Right on the outline, and a plain wall behind it: there a pixel's own colour says best how much of it is them.
  const brink = blur(m, w, h, Math.max(0.9, S * 0.0014)).map((v) => 4 * v * (1 - v));
  const rough = near(each(n, (i) => Math.abs(lg[i] - rimLight(rims, 4, i))), outside.map((v) => v + 1e-4), w, h, S * 0.01);
  // Fair hair thins out at its edge, so a flash catches less and less of it there: it fades into the room, where a hard bright edge would look cut out.
  const thins = blur(m, w, h, S * 0.008);
  maps.push(shadow || new Float32Array(n), wisps, each(n, (i) => ease(0.1, 0.5, brink[i]) * (1 - ease(0.12, 0.35, rough[i]))), fall || new Float32Array(n).fill(1),
    each(n, (i) => { const share = clamp(hair[i] / all[i]) * Math.max(lit.fair[i] / Math.max(clamp(hair[i] / all[i]), 1e-3), 0); return 1 - share * (1 - ease(0.42, 0.93, thins[i])); }));

  // (Noise comes up with the light, so each bit's cleaned for how much more it gets.)
  const brighter = each(n, (i) => Math.max(lit.push, skin[i] > 0.5 ? 0 : (rest[i] / all[i]) * Math.log(lit.more[2][i])));
  const { soft: softness } = crispen(px, W, H, reader(weave([m, s, each(n, (i) => rest[i] * m[i]), brighter], w, h), W, H));
  const back = reader(weave(maps, w, h), W, H);
  const rim = reader(weave([...rims, ...strand, ...beyond], w, h), W, H);
  const [gap, r, them1, wall1] = [new Float32Array(3), new Float32Array(14), new Float32Array(3), new Float32Array(3)];
  const k = W / w;
  const pore = Math.max(1.1, Math.max(0, ...lit.faces.map((f) => f.d)) * k * 0.013 || S * k * 0.0016);
  const pores = 0.55 - 0.4 * ease(0.7, 1, softness[0]); // a crisp photo has its own
  const dot = flash === true ? glints(lit.faces, (x, y) => logs[px[(y * W + x) * 4 + 3]], W, H, k) : [];
  const out = new Float32Array(3);
  for (let y = 0; y < H; y++) {
    back.row(y);
    for (let x = 0; x < W; x++) {
      const j = (y * W + x) * 4;
      back.at(x, v);
      const light = px[j + 3];
      let mine = ease(0.06, 0.94, (v[0] * light) / 255 + v[1]);
      let [R, G, B] = [byteToLight[px[j]], byteToLight[px[j + 1]], byteToLight[px[j + 2]]];
      for (let q = 0; q < 3; q++) wall1[q] = px[j + q] / 255;
      let [through, thin] = [0, 0];
      if (v[BRINK] > 0.01 || v[WISPS] > 0.01 || (mine > 0.02 && mine < 0.98)) {
        rim.row(y);
        rim.at(x, r);
        let known = ease(0.008, 0.08, Math.min(r[3], r[7]));
        const brink = v[BRINK] * known;
        if (known > 0.01 && (brink > 0.01 || (mine > 0.002 && mine < 0.998))) {
          between(px, j, r, 0, 4, gap);
          const [along, apart, off] = gap;
          // Anywhere else, only where the outline's plainly wrong: black hair it's half sure of isn't half wall.
          const wrong = known * ease(0.25, 0.5, Math.abs(along - mine)) * (1 - ease(0.25, 0.5, off));
          mine += (ease(0.06, 0.94, along) - mine) * Math.max(brink * (1 - ease(0.12, 0.35, off)), wrong) * ease(0.25, 0.5, apart); // (unless it's neither one)
          // It's only taken apart as far as a bit of each would really make what's there.
          known *= 1 - ease(0.08, 0.3, Math.hypot(along - mine, off)) * ease(0.15, 0.35, apart);
        }
        if (mine > 0.002 && mine < 0.998 && known > 0) {
          const [sure, other] = [ease(0.15, 0.75, mine), ease(0.15, 0.75, 1 - mine)];
          const [loose, loose1] = [ease(0.7, 0.97, mine), ease(0.7, 0.97, 1 - mine)]; // (the surer it's all one, the less there is to put right)
          for (let q = 0; q < 3; q++) {
            const seen = px[j + q] / 255;
            const is = clamp((seen - (1 - mine) * r[4 + q]) / mine, 0.55 * r[q] * (1 - loose), 1.5 * r[q] + 0.03 + loose);
            them1[q] = r[q] + (is - r[q]) * sure;
            const was = clamp((seen - mine * them1[q]) / (1 - mine), 0.6 * r[4 + q] * (1 - loose1), 1.4 * r[4 + q] + 0.03 + loose1);
            wall1[q] = seen + (r[4 + q] + (was - r[4 + q]) * other - seen) * known;
            them1[q] = seen + (them1[q] - seen) * known;
          }
        } else for (let q = 0; q < 3; q++) them1[q] = px[j + q] / 255;
        // Phones draw a pale line round people on a plain wall, which goes.
        if (brink > 0.01) {
          const pale = 0.8 * brink * ease(-0.09, -0.02, luma(px[j] - 255 * r[4], px[j + 1] - 255 * r[5], px[j + 2] - 255 * r[6]) / 255);
          for (let q = 0; q < 3; q++) wall1[q] += (r[4 + q] - wall1[q]) * pale;
        }
        if (v[WISPS] > 0.01) {
          between(px, j, r, 11, 8, gap);
          // (Something that's neither the hair's colour nor what's behind is a glint, if what's behind is blue sky.)
          through = v[WISPS] * (1 - ease(0.06, 0.2, r[13] - r[11]) * ease(0.07, 0.17, gap[2]));
          let [dot, apart] = [0, 1e-5];
          for (let q = 0; q < 3; q++) { const [from, seen] = [lightOf(r[8 + q]), lightOf(px[j + q] / 255)]; const d = lightOf(r[11 + q]) - from; dot += (seen - from) * d; apart += d * d; }
          thin = clamp(dot / apart);
          for (let q = 0; q < 3; q++) { them1[q] += (r[8 + q] - them1[q]) * through * 0.75; wall1[q] += (r[11 + q] - wall1[q]) * through; }
          if (through > 0.004) mine = Math.min(mine, 0.997); // so both get printed
        }
        [R, G, B] = [lightOf(them1[0]), lightOf(them1[1]), lightOf(them1[2])];
      }
      if (v[THIN] < 0.998) { if (mine > 0.998) for (let q = 0; q < 3; q++) wall1[q] = px[j + q] / 255; mine *= v[THIN]; }
      if (mine < 0.998) {
        let dim = (v[SHADOW] > 0.004 ? 1 - IN_SHADOW * v[SHADOW] : 1) * v[FALL];
        if (dim < 0.995) {
          const lights = [0, 1, 2].map((q) => lightOf(wall1[q]));
          dim += (1 - dim) * 0.65 * ease(0.45, 0.95, Math.max(...lights)); // lamps and signs stay bright
          for (let q = 0; q < 3; q++) wall1[q] = stored(lights[q] * dim);
        }
        print(room, wall1[0], wall1[1], wall1[2], out);
      }
      if (mine > 0.002) {
        const sparkle = v[SKIN] > 0.1 ? pores * (0.6 * dots(x / pore, y / pore) + 0.5 * dots(x / (pore * 2.2) + 31, y / (pore * 2.2) + 17)) : 0;
        theirs(R, G, B, v, sparkle, person);
        for (let q = 0; q < 3; q++) {
          const [back1, front] = [out[q], person[q]];
          out[q] = mine < 0.998 ? back1 + (front - back1) * mine : front;
          // Hair with the wall showing through is a sum of light, not of colours.
          if (through > 0.004) out[q] += (stored(lightOf(back1) * thin + lightOf(front) * (1 - thin)) - out[q]) * through;
        }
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
