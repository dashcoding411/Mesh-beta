// Collages from roll photos (features/rolls/Collage.jsx): a photo-booth
// strip, a contact sheet or a spread of prints, with joinmesh.social on the
// bottom border. The layouts are plain numbers, so they can be tested; the
// drawing is below them. Made on the device: nothing is uploaded.
import { STAMP_COLOR, stampLayout, stampText } from "@/lib/camera/stamp";

export const COLLAGE_STYLES = [
  { id: "strip", label: "Strip", max: 4 },
  { id: "grid", label: "Grid", max: 9 },
  { id: "prints", label: "Prints", max: 6 },
];
/** How many photos a style takes: the first ones picked. */
export const collageMax = (style) => COLLAGE_STYLES.find((s) => s.id === style)?.max || 9;

const STRIP = { width: 900, margin: 52, gap: 24, footer: 300 };
const GRID = { width: 1080, margin: 40, gap: 12, footer: 150 };
const PRINTS = { width: 1080, height: 1350, side: 50, top: 60, footer: 190 };

// Rows of the contact sheet and the spread of prints, by how many photos.
const GRID_ROWS = { 1: [1], 2: [2], 3: [3], 4: [2, 2], 5: [2, 3], 6: [3, 3], 7: [2, 2, 3], 8: [2, 3, 3], 9: [3, 3, 3] };
const PRINT_ROWS = { 1: [1], 2: [2], 3: [2, 1], 4: [2, 2], 5: [3, 2], 6: [3, 3] };
// How each print sits: a few degrees off straight, never the same twice in a row.
const TILTS = [-5, 4, -2.5, 6, -4, 2.5, -6, 3.5, -3];

const portrait = (s) => s.h >= s.w;

/**
 * Where everything goes for `style`, given the photos' sizes ([{ w, h }], in
 * the order picked; only as many as the style takes are used). Returns
 * { width, height, cells, footer }. Strip cells are { x, y, w, h } frames
 * the photo is cropped to fill; grid cells are the photo whole at { x, y, w, h };
 * print cells are { cx, cy, w, h, border, bottom, tilt }: the photo's size
 * inside its white border, centred at (cx, cy) and turned `tilt` degrees.
 */
export function collageLayout(style, sizes) {
  const photos = sizes.slice(0, collageMax(style)).filter((s) => s.w > 0 && s.h > 0);
  const n = photos.length;
  if (!n) throw new Error("A collage needs at least one photo.");

  if (style === "strip") {
    const { width, margin, gap, footer } = STRIP;
    // One shape for every frame: upright when most of the photos are.
    const upright = photos.filter(portrait).length * 2 >= n;
    const w = width - margin * 2;
    const h = Math.round(upright ? (w * 5) / 4 : (w * 4) / 5);
    const cells = photos.map((_, i) => ({ x: margin, y: margin + i * (h + gap), w, h }));
    const bottom = margin + n * h + (n - 1) * gap;
    return { width, height: bottom + footer, cells, footer: { x: 0, y: bottom, w: width, h: footer } };
  }

  if (style === "prints") {
    const { width, height, side, top, footer } = PRINTS;
    const rows = PRINT_ROWS[n];
    const areaW = width - side * 2;
    const areaH = height - top - footer;
    const rowH = areaH / rows.length;
    const cells = [];
    let i = 0;
    rows.forEach((count, r) => {
      const cellW = areaW / count;
      for (let c = 0; c < count; c++, i++) {
        const p = photos[i];
        const border = 0.04;
        const bottom = 0.15;
        // The print's outside, as a share of the photo's width.
        const outW = 1 + border * 2;
        const outH = p.h / p.w + border + bottom;
        // Fits its cell with room to lean, and a little larger with fewer prints.
        const room = n <= 2 ? 0.95 : 0.92;
        const pw = Math.min((cellW * room) / outW, (rowH * room) / outH);
        const nudge = ((i * 37) % 7 - 3) / 100;
        cells.push({
          cx: Math.round(side + cellW * (c + 0.5) + cellW * nudge),
          cy: Math.round(top + rowH * (r + 0.5) - rowH * nudge * 0.6),
          w: Math.round(pw),
          h: Math.round((pw * p.h) / p.w),
          border: Math.round(pw * border),
          bottom: Math.round(pw * bottom),
          tilt: n === 1 ? -2 : TILTS[i % TILTS.length],
        });
      }
    });
    return { width, height, cells, footer: { x: 0, y: height - footer, w: width, h: footer } };
  }

  // The contact sheet: each row fills the width with its photos whole, so
  // nothing is cropped and every date stamp shows.
  const { width, margin, gap, footer } = GRID;
  const inner = width - margin * 2;
  const cells = [];
  let y = margin;
  let i = 0;
  for (const count of GRID_ROWS[n]) {
    const row = photos.slice(i, i + count);
    const sum = row.reduce((a, p) => a + p.w / p.h, 0);
    const h = Math.round((inner - gap * (count - 1)) / sum);
    let x = margin;
    row.forEach((p, k) => {
      const w = k === count - 1 ? margin + inner - x : Math.round((h * p.w) / p.h);
      cells.push({ x, y, w, h });
      x += w + gap;
    });
    y += h + gap;
    i += count;
  }
  const bottom = y - gap + 24;
  return { width, height: bottom + footer, cells, footer: { x: 0, y: bottom, w: width, h: footer } };
}

/**
 * The part of a `sw` x `sh` photo that fills a `cw` x `ch` frame. A light
 * trim takes it from the top and left, keeping the date stamp in the bottom
 * right corner; a heavy one keeps the middle, a little high, where faces are.
 */
export function coverCrop(sw, sh, cw, ch) {
  const scale = Math.max(cw / sw, ch / sh);
  const w = cw / scale;
  const h = ch / scale;
  const fx = (sw - w) / sw <= 0.12 ? 0.8 : 0.5;
  const fy = (sh - h) / sh <= 0.12 ? 0.8 : 0.4;
  return { x: (sw - w) * fx, y: (sh - h) * fy, w, h };
}

/** `text` cut to fit `max` wide by `measure(text)`, with an ellipsis, without splitting an emoji. */
export function fitText(text, max, measure) {
  if (measure(text) <= max) return text;
  const chars = [...text];
  while (chars.length > 1 && measure(`${chars.join("").trimEnd()}…`) > max) chars.pop();
  return `${chars.join("").trimEnd()}…`;
}

// Drawing

const TONES = {
  light: { paper: "#f6f3ec", strip: "#fbfaf6", ink: "#18181b", muted: "#6b6b74", accent: "#7c3aed", date: "#e46f0a", glow: false, print: "#fffefb", shadow: "rgba(40, 30, 20, 0.28)", grid: "rgba(0, 0, 0, 0.035)", tile: "#18181c" },
  dark: { paper: "#111114", strip: "#0b0b0d", ink: "#f4f4f5", muted: "#a1a1aa", accent: "#a78bfa", date: STAMP_COLOR, glow: true, print: "#fbfbf8", shadow: "rgba(0, 0, 0, 0.55)", grid: "rgba(255, 255, 255, 0.035)", tile: "#26262c" },
};
const DISPLAY = '"Plus Jakarta Sans Variable", "Inter Variable", system-ui, sans-serif';
const TEXT = '"Inter Variable", system-ui, sans-serif';

/** Waits (briefly) for the two fonts the collage is lettered in. */
export function collageFonts() {
  if (typeof document === "undefined" || !document.fonts?.load) return Promise.resolve();
  const loads = Promise.all([
    document.fonts.load(`800 40px ${DISPLAY}`),
    document.fonts.load(`600 28px ${TEXT}`),
  ]).catch(() => {});
  return Promise.race([loads, new Promise((r) => setTimeout(r, 1500))]);
}

function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// The Mesh mark (components/ui/LogoMark.jsx), `size` across from (x, y). Its
// tile is a shade lighter on dark paper, so it still reads as a tile.
function drawMark(ctx, x, y, size, tone) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 64, size / 64);
  roundedRect(ctx, 0, 0, 64, 64, 16);
  ctx.fillStyle = tone.tile;
  ctx.fill();
  const g = ctx.createLinearGradient(0, 0, 64, 64);
  g.addColorStop(0, "#a78bfa");
  g.addColorStop(1, "#e879f9");
  ctx.strokeStyle = g;
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  for (const v of [22, 32, 42]) {
    ctx.moveTo(16, v); ctx.lineTo(48, v);
    ctx.moveTo(v, 16); ctx.lineTo(v, 48);
  }
  ctx.stroke();
  ctx.restore();
}

// The date in the roll camera's orange LED digits; returns how wide it was.
function drawDigits(ctx, text, x, y, height, tone) {
  const { polys, width } = stampLayout(text, height, { stroke: Math.max(1.5, height * 0.08) });
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = tone.date;
  if (tone.glow) { ctx.shadowColor = tone.date; ctx.shadowBlur = height * 0.4; }
  for (const p of polys) {
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  return width;
}

// "joinmesh.social" with the mark before it, its left edge at x and its
// middle at y; returns how wide it all was. `measureOnly` draws nothing.
function drawBrand(ctx, x, y, size, tone, measureOnly = false) {
  ctx.font = `800 ${size}px ${DISPLAY}`;
  const join = ctx.measureText("joinmesh").width;
  const social = ctx.measureText(".social").width;
  const mark = Math.round(size * 1.25);
  const gap = Math.round(size * 0.4);
  const width = mark + gap + join + social;
  if (measureOnly) return width;
  drawMark(ctx, x, y - mark / 2, mark, tone);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = tone.ink;
  ctx.fillText("joinmesh", x + mark + gap, y + size * 0.04);
  ctx.fillStyle = tone.accent;
  ctx.fillText(".social", x + mark + gap + join, y + size * 0.04);
  return width;
}

// The bottom border: the roll's name, the date and joinmesh.social. Centred
// on a strip or a spread of prints; across the band on a contact sheet.
function drawFooter(ctx, box, style, tone, title, date) {
  const stamp = stampText(date);
  ctx.textBaseline = "middle";
  if (style === "grid") {
    const midY = box.y + box.h / 2;
    const left = GRID.margin;
    const brandW = drawBrand(ctx, left, midY, 34, tone);
    const right = box.w - GRID.margin;
    const digitsH = 22;
    const digitsW = stampLayout(stamp, digitsH).width;
    ctx.font = `600 28px ${TEXT}`;
    ctx.fillStyle = tone.ink;
    ctx.textAlign = "right";
    const name = fitText(title, right - left - brandW - 40, (s) => ctx.measureText(s).width);
    ctx.fillText(name, right, midY - 18);
    drawDigits(ctx, stamp, right - digitsW, midY + 8, digitsH, tone);
    return;
  }
  const strip = style === "strip";
  const big = strip ? 48 : 44;
  const cx = box.w / 2;
  let y = box.y + (strip ? 66 : 46);
  ctx.font = `800 ${big}px ${DISPLAY}`;
  ctx.fillStyle = tone.ink;
  ctx.textAlign = "center";
  ctx.fillText(fitText(title, box.w - 120, (s) => ctx.measureText(s).width), cx, y);
  y += big * (strip ? 1.05 : 0.95);
  const digitsH = strip ? 32 : 26;
  const digitsW = stampLayout(stamp, digitsH).width;
  drawDigits(ctx, stamp, cx - digitsW / 2, y - digitsH / 2 + 4, digitsH, tone);
  y += strip ? 92 : 64;
  const brand = strip ? 36 : 30;
  const brandW = drawBrand(ctx, 0, 0, brand, tone, true);
  drawBrand(ctx, cx - brandW / 2, y, brand, tone);
}

/**
 * Draws the collage onto a new canvas and returns it. `photos` are
 * [{ source, w, h }], where `source` is anything drawImage takes; `date` is
 * a Date for the stamp. The caller lets go of the canvas when done.
 */
export function drawCollage({ style, tone: toneId = "dark", photos, title, date }) {
  const tone = TONES[toneId] || TONES.dark;
  const used = photos.slice(0, collageMax(style));
  const layout = collageLayout(style, used.map(({ w, h }) => ({ w, h })));
  const canvas = document.createElement("canvas");
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This phone couldn't make the collage.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  ctx.fillStyle = style === "strip" ? tone.strip : tone.paper;
  ctx.fillRect(0, 0, layout.width, layout.height);
  if (style === "prints") {
    // A faint grid, like a cutting mat, under the prints.
    ctx.strokeStyle = tone.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 40; x < layout.width; x += 40) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, layout.height); }
    for (let y = 40; y < layout.height; y += 40) { ctx.moveTo(0, y + 0.5); ctx.lineTo(layout.width, y + 0.5); }
    ctx.stroke();
  }

  layout.cells.forEach((cell, i) => {
    const p = used[i];
    if (style === "strip") {
      const c = coverCrop(p.w, p.h, cell.w, cell.h);
      ctx.drawImage(p.source, c.x, c.y, c.w, c.h, cell.x, cell.y, cell.w, cell.h);
    } else if (style === "grid") {
      ctx.drawImage(p.source, 0, 0, p.w, p.h, cell.x, cell.y, cell.w, cell.h);
    } else {
      const outW = cell.w + cell.border * 2;
      const outH = cell.h + cell.border + cell.bottom;
      ctx.save();
      ctx.translate(cell.cx, cell.cy);
      ctx.rotate((cell.tilt * Math.PI) / 180);
      ctx.shadowColor = tone.shadow;
      ctx.shadowBlur = Math.round(outW * 0.07);
      ctx.shadowOffsetY = Math.round(outW * 0.025);
      roundedRect(ctx, -outW / 2, -outH / 2, outW, outH, Math.max(2, outW * 0.01));
      ctx.fillStyle = tone.print;
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.drawImage(p.source, 0, 0, p.w, p.h, -outW / 2 + cell.border, -outH / 2 + cell.border, cell.w, cell.h);
      ctx.restore();
    }
  });

  drawFooter(ctx, layout.footer, style, tone, title || "A roll on Mesh", date || new Date());
  return canvas;
}
