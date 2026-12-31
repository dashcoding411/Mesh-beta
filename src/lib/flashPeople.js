// What the flash does to people in a Rolls photo (lib/flash.js has the rest of
// the look). Nobody's painted or redrawn: this works out how much more light
// each part of them gets, so every pore, hair and fold in the finished photo is
// the camera's own. Light from a flash:
// - goes by the skin: usual skin comes out as light as it does in the look, but
//   dark skin stays dark, and people beside each other keep their own;
// - is even, so it fills one-sided shade and calms patches of sun, right along
//   their edges. How even, and how much of a face's own light and shade is left,
//   is matched to faces in the look: a flat photo gets more shape, a hard one less;
// - is white: whatever colour the room threw on them mostly goes, but a flushed
//   cheek stays flushed;
// - hardly shows on black hair and black clothes, which stay black;
// - and shines back off skin and out of eyes (lib/flashShine.js).
// If the phone's own flash lit them (`real`), it's done most of that already.

import { findFaces } from "./faces";
import { DEG, fromLab, hueOf, lightness, luma, luminance, toLab, USUAL } from "./filmColour";
import { blur, clamp, each, ease, enlarge, highest, lowest, near, nearAll, pick, rank, shrink } from "./filters";
import { shineOn } from "./flashShine";
import { trace } from "./outline";
import { mixFor, pinkIn } from "./scene";

const USUAL_LIGHT = fromLab(...USUAL);
const FLUSH = [0.03, -0.07, -0.02]; // what a flushed cheek does to its red, green and blue, in logs
const TOOTH = [0.05, 0, -0.14]; // and a tooth's own, by a flash

/**
 * How much more light skin needs: a multiplier. `skin` is how bright it is now,
 * `to` how light it should come out, and `whites` the brightest things people
 * have on: skin that's dark beside a white shirt is dark skin, not a dark photo.
 */
export function lightFor(skin, whites, to = 66) {
  const want = luminance(to) / skin;
  if (want <= 1) return want ** 0.35;
  const most = 1.2 / Math.max(whites, 0.05);
  return Math.max(want * (1 + (want / most) ** 4) ** -0.25, Math.min(want, luminance(36) / skin, 1.5 * most));
}

// Settles the outline by colour. Right at it a pixel is part person, part wall:
// where its colour sits between theirs and the wall's beside it says how much.
function settle(m, maps, lin, w, h) {
  const n = w * h;
  const reach = Math.max(w, h) * 0.011;
  const seen = lin.map((f) => f.map(Math.cbrt)); // as eyes see brightness
  const beside = (weight) => { const under = blur(weight, w, h, reach); return { under, colour: seen.map((f) => near(f, weight, w, h, reach, under)) }; };
  const them = beside(each(n, (i) => ease(0.9, 0.99, m[i])));
  const wall = beside(each(n, (i) => 1 - ease(0.01, 0.12, m[i])));
  for (let i = 0; i < n; i++) {
    if (m[i] < 0.02 || m[i] > 0.995 || them.under[i] < 0.02 || wall.under[i] < 0.02) continue;
    let [along, apart] = [0, 0];
    for (let c = 0; c < 3; c++) {
      const d = them.colour[c][i] - wall.colour[c][i];
      along += (seen[c][i] - wall.colour[c][i]) * d;
      apart += d * d;
    }
    const is = clamp(along / Math.max(apart, 1e-4));
    const to = m[i] + (is - m[i]) * 0.75 * ease(0.06, 0.2, Math.sqrt(apart));
    for (const map of maps) map[i] = clamp((map[i] * to) / m[i]);
    m[i] = to;
  }
}

/**
 * The people in a photo, or null: `m` is how much of each pixel is a person, and
 * `s` bare skin; `hair`, `skin`, `rest` (clothes) and `head` are lib/outline.js's
 * maps. `gold` is how golden each pixel is, which skin always is.
 */
export function peopleIn(who, { rgb, lin, Y, w, h }) {
  const n = w * h;
  const S = Math.max(w, h);
  const { hair, skin, rest, head } = trace(who, rgb, w, h);
  const m = each(n, (i) => clamp(hair[i] + skin[i] + rest[i]));
  if (m.reduce((a, b) => a + b, 0) < n * 0.0015) return null;
  settle(m, [hair, skin, rest], lin, w, h);
  mend(m, [hair, skin, rest], rgb, w, h);
  addMissedSkin({ m, hair, skin, rest }, { lin, Y, w, h });
  // Hair fades out in wisps, but a sleeve or an arm ends in a line.
  for (let i = 0; i < n; i++) {
    if (m[i] < 0.004 || m[i] > 0.996) continue;
    const firm = 1 - clamp((1.5 * hair[i]) / (hair[i] + skin[i] + rest[i] + 1e-3));
    const to = m[i] + (ease(0.2, 0.8, m[i]) - m[i]) * firm;
    for (const map of [hair, skin, rest]) map[i] = clamp((map[i] * to) / m[i]);
    m[i] = to;
  }
  const s = each(n, (i) => clamp(skin[i]) * m[i]);
  const gold = each(n, (i) => (lin[0][i] - lin[2][i]) / Y[i]);
  // Jeans or a grey sleeve can be taken for skin, but not on somebody whose skin is gold.
  const theirs = pick(gold, (i) => s[i] > 0.6);
  const usual = theirs.length > 60 ? rank(theirs, 0.5) : 0;
  // (If even faces are partly blue, though, it's a sign's light on them, not jeans.)
  const onFaces = pick(gold, (i) => s[i] > 0.6 && head[i] > 0.5);
  const sure = usual > 0.6 && onFaces.length > 60 ? ease(0.1, 0.4, rank(onFaces, 0.1) / usual) : 1;
  if (usual > 0.6 && sure > 0) {
    const here = near(gold, each(n, (i) => s[i] + 1e-3), w, h, S * 0.008);
    const byHead = blur(head, w, h, S * 0.02);
    for (let i = 0; i < n; i++) {
      const cloth = sure * skin[i] * (1 - Math.max(ease(0.32, 0.58, here[i] / usual), ease(0.05, 0.3, byHead[i])));
      skin[i] -= cloth;
      rest[i] += cloth;
      s[i] = clamp(skin[i]) * m[i];
    }
  }
  // A tulip in somebody's hands can be taken for hair, or for skin: but it's far
  // redder than either, and a leaf's green. Then a lock of fair hair lying on a
  // dress can be taken for the dress, but it's the colour of the rest of their hair.
  const red = each(n, (i) => (lin[0][i] - lin[1][i]) / Y[i]);
  const local = (f, weight) => near(f, each(n, (i) => weight[i] + 1e-3), w, h, S * 0.004);
  const blush = rank(pick(red, (i) => s[i] > 0.6 && head[i] > 0.5), 0.5) || 1;
  const [redHair, redSkin] = [local(red, hair), local(red, skin)];
  const greenness = each(n, (i) => (lin[1][i] - Math.max(lin[0][i], lin[2][i])) / Y[i]);
  const green = local(greenness, hair);
  for (let i = 0; i < n; i++) {
    if (m[i] < 0.01) continue;
    const [notHair, notSkin] = [hair[i] * Math.max(ease(1.5, 2.1, redHair[i]), ease(0.06, 0.16, green[i])), skin[i] * (1 - ease(0.05, 0.3, head[i])) * ease(2.6, 3.4, redSkin[i] / Math.max(blush, 0.6))];
    hair[i] -= notHair;
    skin[i] -= notSkin;
    rest[i] += notHair + notSkin;
  }
  // Grass showing between things they hold, or a bunch of leaves, goes with the rest of the green behind them.
  const behind = pick(greenness, (i) => m[i] < 0.03);
  const leafy = behind.length > n * 0.05 ? ease(0.08, 0.2, behind.filter((v) => v > 0.06).length / behind.length) : 0;
  if (leafy > 0) {
    const here = local(greenness, rest);
    for (let i = 0; i < n; i++) {
      const leaf = leafy * ease(0.05, 0.14, here[i]) * clamp(rest[i] / (hair[i] + skin[i] + rest[i] + 1e-3));
      if (leaf < 0.01) continue;
      for (const map of [m, hair, skin, rest]) map[i] *= 1 - leaf;
    }
  }
  const locks = pick(gold, (i) => hair[i] * m[i] > 0.7);
  const fair = locks.length > 200 ? rank(locks, 0.5) : 0;
  if (fair > 0.55) {
    const usualRed = rank(pick(red, (i) => hair[i] * m[i] > 0.7), 0.5);
    const [goldHere, redHere] = [gold, red].map((f) => local(f, rest));
    const byHair = blur(each(n, (i) => hair[i] * m[i]), w, h, S * 0.035);
    for (let i = 0; i < n; i++) {
      if (rest[i] * m[i] < 0.02) continue;
      const like = ease(0.62, 0.85, goldHere[i] / fair) * (1 - ease(1.3, 1.6, goldHere[i] / fair)) * (1 - ease(0.25, 0.5, Math.abs(redHere[i] - usualRed))) * ease(0.04, 0.2, byHair[i]);
      hair[i] += rest[i] * like;
      rest[i] -= rest[i] * like;
    }
  }
  for (let i = 0; i < n; i++) s[i] = clamp(skin[i]) * m[i];
  return { m, s, hair, skin, rest, head, gold };
}

// How much darker than it's meant to be each bit of cloth is, in logs: the
// brightest near it that's the same colour says how light it really is.
function shadeOnCloth(cloth, { lin, Y, lg, w, h }, wide) {
  const n = w * h;
  const S = Math.max(w, h);
  const tint = [0, 2].map((c) => each(n, (i) => clamp(lin[c][i] / Y[i], 0, 4)));
  const about = (weight, reach) => { const under = blur(weight, w, h, reach); return [lg, ...tint].map((f) => near(f, weight, w, h, reach, under)); };
  const is = about(cloth.map((v) => v + 1e-4), Math.max(wide * 0.8, S * 0.01));
  const lit = about(each(n, (i) => (cloth[i] + 1e-4) * Math.min(Y[i], 0.8) ** 1.5 + 1e-7), S * 0.075);
  return each(n, (i) => {
    const x = clamp(is[0][i] - lit[0][i], -3, 0);
    const same = 1 - ease(0.35, 0.9, Math.abs(is[1][i] - lit[1][i]) + Math.abs(is[2][i] - lit[2][i]));
    // Black beside white looks just like white in deep shade, so only cloth with
    // a colour to it gets the benefit of the doubt.
    const most = 0.35 + 1.3 * ease(0.2, 0.6, Math.abs(lit[1][i] - 1) + Math.abs(lit[2][i] - 1));
    return x * same * (1 - ease(most, 1.8 * most + 0.2, -x));
  });
}

// A seam across somebody's shirt, or a patch of plain wall taken for one, has no
// edge in the photo to be there for. So how much is them spreads over whatever's
// plain, stopping at edges (a recursive filter, Gastal and Oliveira's), and where
// that disagrees with the outline outright, it's right.
function mend(m, maps, rgb, w, h) {
  const n = w * h;
  const far = Math.max(w, h) * 0.08;
  const [r, g, b] = rgb;
  const step = (i, j) => 1 + (far * (Math.abs(r[i] - r[j]) + Math.abs(g[i] - g[j]) + Math.abs(b[i] - b[j]))) / (0.08 + 0.5 * (g[i] + g[j])); // (as eyes see it: a small step in the dark is a big one)
  const [across, down] = [each(n, (i) => (i % w ? step(i, i - 1) : 0)), each(n, (i) => (i >= w ? step(i, i - w) : 0))];
  const flat = Float32Array.from(m);
  for (let pass = 2; pass >= 0; pass--) {
    const fade = (-Math.SQRT2 * Math.sqrt(63)) / (far * Math.sqrt(3) * 2 ** pass);
    const [along, up] = [across, down].map((d) => d.map((v) => Math.exp(fade * v)));
    for (let y = 0; y < h; y++) {
      const o = y * w;
      for (let i = o + 1; i < o + w; i++) flat[i] += along[i] * (flat[i - 1] - flat[i]);
      for (let i = o + w - 2; i >= o; i--) flat[i] += along[i + 1] * (flat[i + 1] - flat[i]);
    }
    for (let i = w; i < n; i++) flat[i] += up[i] * (flat[i - w] - flat[i]);
    for (let i = n - w - 1; i >= 0; i--) flat[i] += up[i + w] * (flat[i + w] - flat[i]);
  }
  const beside = nearAll(maps, each(n, (i) => m[i] + 1e-4), w, h, Math.max(w, h) * 0.012);
  for (let i = 0; i < n; i++) {
    const sure = ease(0.12, 0.35, Math.abs(flat[i] - m[i]));
    if (sure < 0.01) continue;
    const to = m[i] + (ease(0.2, 0.8, flat[i]) - m[i]) * sure;
    // What's added is what's beside it: more shirt, or more arm.
    const all = beside[0][i] + beside[1][i] + beside[2][i] + 1e-4;
    maps.forEach((map, k) => { map[i] = to > m[i] ? map[i] + (to - m[i]) * (beside[k][i] / all) : map[i] * (to / Math.max(m[i], 1e-4)); });
    m[i] = to;
  }
}

// The shaded side of a hand round a glass, a fingertip or the edge of an arm can
// be missed. It's skin if it's right beside skin, and a colour that's common on
// theirs and rare behind them. Not by much, or a tan wall would be skin too.
const [BINS, SPAN] = [20, [[-1, 3], [-1.8, 3.2], [-5.5, 5.5]]];
function addMissedSkin({ m, hair, skin, rest }, { lin, Y, w, h }) {
  const n = w * h;
  const S = Math.max(w, h);
  const bin = (v, [from, wide]) => clamp(Math.floor(((v - from) / wide) * BINS), 0, BINS - 1);
  const key = each(n, (i) => {
    const [r, g, b, y] = [lin[0][i], lin[1][i], lin[2][i], Y[i]].map((v) => Math.log(v + 0.004));
    return (bin(r - g, SPAN[0]) * BINS + bin(b - g, SPAN[1])) * BINS + bin(y, SPAN[2]);
  });
  const common = (weight) => {
    let counts = new Float32Array(BINS ** 3);
    let all = 1;
    for (let i = 0; i < n; i++) { const v = weight(i); counts[key[i]] += v; all += v; }
    for (const step of [BINS ** 2, BINS, 1, BINS ** 2, BINS, 1]) counts = counts.map((v, q) => { const at = Math.floor(q / step) % BINS; return 0.5 * v + 0.25 * (at ? counts[q - step] : v) + 0.25 * (at < BINS - 1 ? counts[q + step] : v); });
    return counts.map((v) => v / all + 2e-6);
  };
  const besideSkin = blur(each(n, (i) => (skin[i] * m[i] > 0.8 ? 1 : 0)), w, h, S * 0.02);
  const besideThem = blur(each(n, (i) => (m[i] > 0.5 ? 1 : 0)), w, h, S * 0.08);
  const [onSkin, behind] = [common((i) => (skin[i] * m[i] > 0.9 ? 0.15 + besideSkin[i] : 0)), common((i) => (m[i] < 0.02 ? 0.05 + besideThem[i] : 0))];
  const odds = blur(each(n, (i) => Math.log(onSkin[key[i]] / behind[key[i]])), w, h, S * 0.002);
  for (let i = 0; i < n; i++) {
    if (m[i] > 0.6 || besideSkin[i] < 0.04) continue;
    const add = ease(1.2, 2.6, odds[i]) * ease(0.04, 0.16, besideSkin[i]) * (1 - m[i]);
    for (const map of [hair, rest]) map[i] *= 1 - add;
    skin[i] += add * (1 - skin[i]);
    m[i] += add;
  }
}

// The light on their skin without their features: small dark things (eyes, brows,
// a mouth) are filled in and small bright ones levelled, but the edge between
// sun and shade stays where it is. `gap` is how far apart eyes are.
function plainLight(lg, s, w, h, gap) {
  const skins = s.map((v) => v + 1e-3);
  const about = near(lg, skins, w, h, gap * 0.3);
  const filled = blur(each(lg.length, (i) => (s[i] > 0.5 ? lg[i] : about[i])), w, h, Math.max(0.6, gap * 0.03));
  // Done small, so it's quick however big a face is.
  const k = Math.max(1, Math.floor((gap * 0.15) / 4));
  const [tw, th] = [Math.max(8, Math.round(w / k)), Math.max(8, Math.round(h / k))];
  const r = Math.max(1, Math.round((gap * 0.15 * tw) / w));
  let f = k > 1 ? shrink(filled, w, h, tw, th) : filled;
  for (const go of [highest, lowest, lowest, highest]) f = go(f, tw, th, r);
  return near(k > 1 ? enlarge(f, tw, th, w, h) : f, skins, w, h, Math.max(0.8, gap * 0.07));
}

// How spread out values are, not counting the odd extreme one.
const spreadOf = (values) => (values.length < 40 ? 0 : (rank(values, 0.9) - rank(values, 0.1)) / 2.56);

/**
 * The light for each pixel, or null if there's no skin to go by. In logs, so
 * adding is brightening. For skin: `lift` is how much more it gets and `tint` the
 * change to its red, green and blue, after which it's printed as `print` says
 * for faces and `body` for the rest (`skinTable` in lib/filmColour.js); `plain` is the light on it without their
 * features, `about` right round each spot, `crisp` how much more (or less) its
 * detail stands out, and `onFace` where it's a face, but not eyes. `gloss` is the
 * flash's own shine. For everything else on them: `others`, `warm`, `strands`, the
 * light round about in their hair, `fair` how much of a pixel is fair hair, and
 * `drab` how much is hair some light has made blue.
 *
 * For the whole photo: `was` is how light faces were, `push` how much more light
 * they get, `level` how far patches of sun on them are evened out, `haze` a veil over people with the light behind them, which a flash
 * would drown out, `faces` lib/faces.js's, `mix` lib/scene.js's, and `fill` and
 * `brown` how far the flash fills dark features, and how black brows and beards
 * are, which go by how fair people's hair is. `scene` is what `lookBehind` saw,
 * and `black` the photo's own.
 */
export function lightPeople({ m, s, hair, skin, rest, head, gold }, photo, { scene, real, black }) {
  const { w, h, lin, lg } = photo;
  const { day } = scene;
  const n = w * h;
  const S = Math.max(w, h);

  // What to go by: their faces, or any skin if that's all there is. (A sliver of
  // face on somebody looking down may only be the shadow on it.)
  const face = pick(lg, (i) => s[i] > 0.6 && head[i] > 0.5);
  const bare = pick(lg, (i) => s[i] > 0.6);
  const byFace = face.length > 60 && face.length > Math.min((0.045 * S) ** 2, bare.length * 0.2);
  if (!byFace && bare.length <= 60) return null;
  const on = byFace ? (i) => s[i] > 0.6 && head[i] > 0.5 : (i) => s[i] > 0.6;
  const middle = rank(byFace ? face : bare, 0.5);
  const was = lightness(Math.exp(middle));
  const colour = lin.map((f) => each(n, (i) => Math.log(Math.max(f[i], 1e-3)) - lg[i]));
  const usual = colour.map((f) => rank(pick(f, on), 0.5));
  const faces = findFaces({ light: lg, face: each(n, (i) => (head[i] > 0.5 ? clamp(skin[i]) * m[i] : 0)) }, w, h);
  const gap = Math.max(0, ...faces.map((f) => (f.seen ? f.d : 0))) || Math.sqrt(face.length > 60 ? face.length : 900) * 0.45;
  const wide = clamp(gap / 3, S * 0.006, S * 0.06); // about as far as an eye socket goes

  // How light it should come out. Black hair with deep gold skin is a sign that skin isn't to come out pale.
  const worn = pick(lg, (i) => m[i] > 0.9 && s[i] < 0.3);
  const whites = Math.min(1, Math.exp(worn.length > 60 ? Math.max(rank(worn, 0.92), middle) : middle + 0.45));
  const locks = pick(lg, (i) => hair[i] * m[i] > 0.6);
  const bySkin = each(n, (i) => s[i] + 0.002 * m[i]);
  const hairs = each(n, (i) => hair[i] * m[i] + 5e-4);
  const [hairLight, hairGold] = nearAll([lg, gold], hairs, w, h, S * 0.02);
  const [skinLight, skinGold] = nearAll([lg, gold], bySkin, w, h, S * 0.05);
  const fairHere = each(n, (i) => ease(-2, -0.7, hairLight[i] - skinLight[i]) * ease(0.3, 0.7, hairGold[i] / Math.max(skinGold[i], 0.3))); // black curls in the sun are light, but not golden
  const blonde = locks.length > 60 ? pick(fairHere, (i) => hair[i] * m[i] > 0.6).reduce((a, b) => a + b, 0) / locks.length : 0.4;
  const deep = (1 - blonde) * (0.55 + 0.45 * ease(1.35, 1.9, rank(pick(gold, (i) => s[i] > 0.6), 0.5)));
  const mix = mixFor(scene, was);
  const light = lightness(Math.exp(middle) * clamp(lightFor(Math.exp(middle), whites, 65 - 2 * day - 4.5 * deep - 12 * mix.nightOut + 4 * mix.intoSun), 0.5, 9)); // a night out stays moody, and a flash against the sun goes all in
  // Skin that's colourful in the photo comes out a little more so, and pale skin less: the same for everybody looks like fake tan.
  // (Unless it's the light that took its colour, like open shade under a blue sky, which leaves it pinker than skin is.)
  const [, red, gold1] = toLab(...usual.map((v) => clamp(Math.exp(v) * 0.2)));
  const theirs = Math.hypot(red, gold1);
  const colourful = theirs + Math.max(0, 28 - theirs) * (gold1 > 0 ? ease(8, 26, 51 - hueOf(red, gold1)) : 1);
  const pink = (0.2 + 0.8 * blonde) * pinkIn(mix);
  const print = { light, rich: clamp(32.5 + 0.2 * colourful, 36, 40) + 1.5 * deep + 3 * mix.nightOut, hue: 49.5 + 3 * mix.nightOut - 11 * pink };
  // Arms and shoulders come out the same gold every time, whatever their face does.
  const body = { light, rich: 44 - 3 * deep, hue: 49.5 + 3 * mix.nightOut };

  // The light on them, evened out: along its own edges, and only as far as the look does.
  const plain = plainLight(lg, s, w, h, gap);
  const onFace = blur(each(n, (i) => (head[i] > 0.5 ? s[i] : 0)), w, h, gap * 0.25).map((v) => ease(0.12, 0.4, v));
  const [spread, detail] = [plain, each(n, (i) => lg[i] - plain[i])].map((f) => [spreadOf(pick(f, (i) => s[i] > 0.75 && onFace[i] > 0.7)), spreadOf(pick(f, (i) => s[i] > 0.75 && onFace[i] < 0.3))]);
  const keep = [0.2, 0.3].map((want, k) => (spread[k] ? clamp((want / spread[k]) ** 0.85, 0.3, 1) : 0.6)).map((v) => (real ? 0.6 + 0.4 * v : v));
  const crisper = [0.35, 0.31].map((want, k) => (detail[k] ? clamp((want / detail[k]) ** 0.7, 0.72, 1.45) : 1) - 1).map((v) => (real ? 0.4 * v : v));
  const skins = s.map((v) => v + 1e-3);
  const about = near(lg, skins, w, h, gap * 0.28);
  const { gloss, round, eyes, cheeks, mouth } = shineOn({ s, head, m, faces }, photo, near(lg, skins, w, h, gap * 0.45), wide);
  const lift = each(n, (i) => {
    const x = plain[i] - middle;
    const kept = keep[1] + (keep[0] - keep[1]) * onFace[i];
    const evened = (kept - 1) * x - (x < -0.9 ? 0.3 * (x + 0.9) : 0); // deep shade gets a bit more
    return clamp(evened, -1.1, 2) + (real ? 0 : round[i] + 0.5 * eyes[i] - 0.15 * (1 - onFace[i])); // (strongest on their faces)
  });
  const crisp = each(n, (i) => crisper[1] + (crisper[0] - crisper[1]) * onFace[i]);

  // Its colour, put where the print wants it. A lamp to one side and a window to
  // the other colour half a face each, which a flash would drown out, so most of
  // that goes. What's smaller stays: a flushed cheek, lips, freckles.
  const at = USUAL_LIGHT.map((v, c) => Math.log(v) - usual[c] - middle);
  const [close, small, broad] = [Math.max(0.6, gap * 0.02), Math.max(0.7, gap * 0.045), gap * 0.4].map((far) => nearAll(colour, skins, w, h, far));
  // (Teeth and the whites of eyes are white, not skin. They're far whiter than skin that shines.)
  const white = each(n, (i) => { const at = Math.max(eyes[i], mouth[i]); return at < 0.05 ? 0 : at * ease(0.36, 0.68, close[2][i] - broad[2][i] - close[0][i] + broad[0][i]) * ease(-0.1, 0.2, lg[i] - about[i]); });
  const tint = colour.map((_, c) => {
    const [here, wider] = [small[c], broad[c]];
    return each(n, (i) => {
      const off = wider[i] - usual[c];
      const asSkin = at[c] - off + 0.09 * Math.tanh(off / 0.25) - (here[i] - wider[i]) + 0.25 * Math.tanh((here[i] - wider[i]) / 0.25) + pink * FLUSH[c] * cheeks[i];
      return white[i] > 0.01 ? asSkin + (Math.log(luma(...USUAL_LIGHT)) + TOOTH[c] - close[c][i] - middle - asSkin) * white[i] : asSkin;
    });
  });

  // Hair and clothes. Dark hair gives back little, fair hair a lot, and hair the sun's on already hardly needs it.
  const gain = Math.log(clamp(lightFor(Math.exp(middle), whites, (real ? 67 : 66 - 6 * day) - 5 * deep - 10 * mix.nightOut), 0.7, 5.6 - 2.2 * ease(20, 34, was)));
  const heads = each(n, (i) => head[i] * m[i]);
  const onHead = blur(heads, w, h, wide * 0.6);
  const strands = near(lg, hairs, w, h, Math.max(1.2, gap * 0.35));
  const broadly = near(lg, hairs, w, h, gap * 0.8);
  const cloth = each(n, (i) => rest[i] * m[i]);
  const clothes = cloth.map((v) => v + 5e-4);
  const [clothLight, clothNear] = [0.012, 0.004].map((k) => near(lg, clothes, w, h, S * k));
  const own = lin.map((f) => each(n, (i) => f[i] / photo.Y[i])); // colour, however light or dark
  const [onClothes, onHair] = [nearAll(own, clothes, w, h, S * 0.006), nearAll(own, hairs, w, h, S * 0.004)];
  const part = clamp(1 - 0.5 * Math.exp(-0.9 * gain), 0.4, 0.8); // how much of the light on them is now the flash's
  const evenly = (x) => Math.log((1 - part) * Math.exp(x) + part) - x; // what it adds to cloth `x` darker than it should be
  const folds = real ? null : shadeOnCloth(cloth, photo, wide);
  const large = blur(cloth, w, h, S * 0.035);
  // White, or as good as, for the light it's in: lamps turn it yellow and evenings
  // blue. By day, the lighter it is beside skin, the surer it's white in the shade of a blue sky and not pale blue.
  const whitish = each(n, (i) => {
    if (m[i] < 0.003) return 1;
    const [r, g, b] = onClothes.map((f) => Math.max(f[i], 0.05));
    const apart = Math.max(r, g, b) - Math.min(r, g, b);
    const sure = ease(0.6, 1.2, clothNear[i] - middle) * (0.2 + 0.8 * day);
    return r > b ? 1 - ease(0.55, 1.05, apart) : 1 - ease(0.25 + 0.75 * sure, 0.6 + 0.9 * sure, apart);
  });
  const pale = near(whitish, clothes, w, h, S * 0.012);
  const usualHair = locks.length > 60 ? rank(locks, 0.5) : middle - 1.5;
  const others = each(n, (i) => {
    if (m[i] < 0.003 || real) return gain;
    const lit = clamp(lg[i] - middle + 0.5, 0, 1.2) * (1 - fairHere[i]);
    const forHair = (gain > 0 ? gain * (0.35 + 0.3 * fairHere[i]) : gain) * (1 - 0.8 * lit) + 0.3 * fairHere[i] * clamp(usualHair - broadly[i], -1.5, 1.5);
    // Black clothes are ones much darker than skin, or nearly black with no colour to them, however dim the skin is.
    const plainly = 1 - ease(0.5, 1, Math.max(onClothes[0][i], onClothes[1][i], onClothes[2][i]) - Math.min(onClothes[0][i], onClothes[1][i], onClothes[2][i]));
    const dark = Math.max(1 - ease(-2.1, -1, clothLight[i] - middle), plainly * (1 - ease(-4.2, -2.7, clothLight[i])));
    let onCloth = gain * (0.9 - 0.65 * dark) + 0.85 * evenly(folds[i]) * (1 - ease(1, 1.6, -folds[i])) * (1 - dark) * (1 - ease(0.1, 0.5, onHead[i]));
    if (gain > 0) {
      // Indoors, a coloured sleeve as light as skin has a lamp on it already, so it hardly needs more. And no colour glows.
      onCloth -= (1 - 0.75 * day) * (1 - pale[i]) * (1 - dark) * Math.min(0.75 * onCloth, 0.55 * Math.max(0, clothLight[i] - middle + 0.7));
      // Under a blue sky, cloth that's lighter than skin and isn't blue itself has the sun on it, which a flash hardly adds to.
      onCloth *= 1 - 0.85 * mix.clearDay * ease(0.2, 0.8, clothNear[i] - middle) * (1 - ease(-0.05, 0.2, onClothes[2][i] - onClothes[0][i]));
      // Nor does a glass in their hand, with the lights behind showing through it.
      onCloth *= 1 - (1 - day) * ease(0.3, 1, clothNear[i] - middle) * ease(0.6, 0.35, large[i]);
      const most = Math.max(clothNear[i] - 0.6 * mix.nightOut, Math.log(0.28 - 0.14 * mix.nightOut + 0.62 * pale[i]));
      onCloth -= 0.75 * Math.max(0, clothNear[i] + onCloth - most);
    }
    return (forHair * hair[i] + onCloth * rest[i] + gain * skin[i]) / (skin[i] + hair[i] + rest[i] + 1e-4);
  });

  // Their colour goes by the skin beside them: as far from white as the light on that is, it's the light's, not theirs.
  const warm = [0, 1, 2].map(() => new Float32Array(n));
  const drab = new Float32Array(n);
  const reach = Math.max(wide * 1.6, S * 0.03);
  const under = blur(bySkin, w, h, reach);
  const local = lin.map((f) => near(f, bySkin, w, h, reach, under));
  for (let i = 0; i < n; i++) {
    if (m[i] < 0.003) continue;
    const c = local.map((f) => f[i]);
    const y = Math.max(luma(...c), 1e-5);
    const [L, a, b] = toLab(...c.map((v) => Math.min(1, (v / y) * 0.24))); // as if it were all equally bright
    const C = Math.hypot(a, b);
    let hue = hueOf(a, b);
    if (hue < -110) hue += 360;
    const natural = C < 6 ? 50 : clamp(hue, 51 - 13 * blonde, 58 - 8 * blonde);
    const kept = clamp(C, 22, 34);
    const rich = kept + (31 - kept) * ease(4, 40, natural - hue);
    const o = fromLab(L, rich * Math.cos(natural * DEG), rich * Math.sin(natural * DEG)).map((v) => clamp(v));
    const oy = Math.max(luma(...o), 1e-5);
    const share = (real ? 0.4 : 0.8 + 0.18 * ease(30, 80, natural - hue)) * ease(0.002, 0.04, under[i]) * (1 - 0.45 * rest[i]); // (all but gone if it was blue or purple)
    for (let j = 0; j < 3; j++) warm[j][i] = share * Math.log(clamp(o[j] / oy / Math.max(c[j] / y, 0.02), 0.3, 2.6));
    // Hair's brown, black or fair. If it's blue or purple, that's the sky or a stage light on it.
    const locksHere = hair[i] / (skin[i] + hair[i] + rest[i] + 1e-3);
    if (locksHere > 0.02) drab[i] = 0.92 * locksHere * ease(0.8, 1.4, (Math.max(onHair[2][i], 0.05) * Math.exp(warm[2][i])) / (Math.max(onHair[0][i], 0.05) * Math.exp(warm[0][i])));
    // White clothes, or nearly, are white by a flash, not the lamps' yellow or the evening's blue.
    const white = pale[i] * ease(-1.6, -0.5, clothLight[i] - middle) * clamp(rest[i]) * (real ? 0.5 : 0.85);
    if (white > 0.01) onClothes.forEach((f, j) => { warm[j][i] += (-Math.log(Math.max(f[i], 0.05)) - warm[j][i]) * white; });
  }

  // A grey streak in brown or fair hair is the sky on it: it goes the colour of the rest. (Grey hair hasn't any to go by.)
  if (locks.length > 60 && !real) {
    const seen = onHair.map((f, j) => each(n, (i) => Math.max(f[i], 0.05) * Math.exp(warm[j][i])));
    const goldenness = each(n, (i) => (seen[0][i] - seen[2][i]) / Math.max(luma(seen[0][i], seen[1][i], seen[2][i]), 0.05));
    const golden = each(n, (i) => hairs[i] * ease(0.3, 0.6, goldenness[i]));
    const [goldenNear, hairsNear] = [golden, hairs].map((f) => blur(f, w, h, gap * 1.6));
    const rest1 = nearAll(seen, golden.map((v) => v + 1e-6), w, h, gap * 1.6);
    for (let i = 0; i < n; i++) {
      const locksHere = hair[i] / (skin[i] + hair[i] + rest[i] + 1e-3);
      const grey = 0.9 * locksHere * ease(0.12, 0.35, goldenNear[i] / hairsNear[i]) * (1 - ease(0.15, 0.45, goldenness[i]));
      if (grey > 0.01) for (let j = 0; j < 3; j++) warm[j][i] += grey * Math.log(Math.max(rest1[j][i], 0.05) / seen[j][i]);
    }
  }

  const fine = blur(lg, w, h, S * 0.0022);
  const darkest = Math.exp(rank(pick(fine, (i) => m[i] > 0.9), 0.03));
  const haze = real ? 0 : clamp(darkest * 0.85 - black, 0, 0.012) * ease(Math.log(1.4), Math.log(2.8), gain);
  const fair = each(n, (i) => fairHere[i] * clamp(hair[i] / (skin[i] + hair[i] + rest[i] + 1e-3)));
  const push = Math.log(luminance(light)) - middle;
  return { print, body, mix, push, level: real ? 0 : 0.5, fill: 0.1 + 0.22 * blonde, brown: 1 - 0.85 * blonde, was, lift, tint, plain, about, crisp, onFace: each(n, (i) => onFace[i] * (1 - 0.9 * eyes[i])), others, warm, drab, strands, fair, gloss: real ? new Float32Array(n) : gloss, haze, faces };
}
