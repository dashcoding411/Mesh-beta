import { describe, expect, it } from "vitest";
import { collageLayout, collageMax, coverCrop, fitText } from "@/features/rolls/collageLayout";

const P = { w: 1536, h: 2048 }; // a roll photo held upright
const L = { w: 2048, h: 1536 }; // and held sideways
const many = (n, size = P) => Array.from({ length: n }, () => ({ ...size }));
const inside = (layout) => layout.cells.every((c) => c.x >= 0 && c.y >= 0 && c.x + c.w <= layout.width && c.y + c.h <= layout.footer.y);

describe("collage layouts", () => {
  it("takes at most a style's share of the photos, the first ones picked", () => {
    expect(collageMax("strip")).toBe(4);
    expect(collageMax("grid")).toBe(9);
    expect(collageMax("prints")).toBe(6);
    expect(collageLayout("strip", many(7)).cells).toHaveLength(4);
    expect(collageLayout("grid", many(12)).cells).toHaveLength(9);
    expect(collageLayout("prints", many(12)).cells).toHaveLength(6);
    expect(() => collageLayout("grid", [])).toThrow();
  });

  it("stacks a strip in frames of one shape, with the border at the bottom", () => {
    for (const n of [1, 2, 3, 4]) {
      const l = collageLayout("strip", many(n));
      expect(inside(l)).toBe(true);
      expect(new Set(l.cells.map((c) => `${c.w}x${c.h}`)).size).toBe(1);
      expect(l.cells[0].h / l.cells[0].w).toBeCloseTo(1.25, 2); // upright photos: 4:5 frames
      expect(l.footer.y + l.footer.h).toBe(l.height);
      for (let i = 1; i < n; i++) expect(l.cells[i].y).toBeGreaterThan(l.cells[i - 1].y + l.cells[i - 1].h);
    }
    // Mostly sideways photos get sideways frames.
    const wide = collageLayout("strip", [L, L, P]);
    expect(wide.cells[0].w / wide.cells[0].h).toBeCloseTo(1.25, 2);
  });

  it("lays a grid out with every photo whole, rows filling the width", () => {
    for (let n = 1; n <= 9; n++) {
      const l = collageLayout("grid", [...many(n - 1), L]);
      expect(inside(l)).toBe(true);
      expect(l.cells).toHaveLength(n);
      // Nothing cropped: each cell keeps its photo's shape (to a pixel or two).
      l.cells.forEach((c, i) => {
        const p = i === n - 1 ? L : P;
        expect(Math.abs(c.w / c.h - p.w / p.h)).toBeLessThan(0.02);
      });
      // Each row runs edge to edge between the margins.
      const rows = new Map();
      l.cells.forEach((c) => rows.set(c.y, Math.max(rows.get(c.y) || 0, c.x + c.w)));
      for (const right of rows.values()) expect(right).toBe(l.width - 40);
    }
  });

  it("spreads prints inside the picture, above the border", () => {
    for (let n = 1; n <= 6; n++) {
      const l = collageLayout("prints", many(n));
      expect(l.width).toBe(1080);
      expect(l.height).toBe(1350);
      l.cells.forEach((c) => {
        const outH = c.h + c.border + c.bottom;
        expect(c.cx - c.w / 2).toBeGreaterThan(0);
        expect(c.cx + c.w / 2).toBeLessThan(l.width);
        expect(c.cy + outH / 2).toBeLessThanOrEqual(l.footer.y + 10);
        expect(c.bottom).toBeGreaterThan(c.border); // the thicker edge at the bottom, like a print
        expect(Math.abs(c.tilt)).toBeLessThanOrEqual(6);
      });
    }
  });
});

describe("cropping a photo into a frame", () => {
  it("keeps the date stamp in the corner when only a little is trimmed", () => {
    // Upright 3:4 into a 4:5 frame: a sliver comes off, mostly from the top.
    const c = coverCrop(1536, 2048, 812, 1015);
    expect(c.w).toBeCloseTo(1536, 0);
    expect(c.y + c.h).toBeGreaterThan(2048 * 0.96); // the stamp sits about 91 to 95.5% down
    expect(c.y).toBeGreaterThan(0);
  });

  it("keeps the middle when a lot is trimmed", () => {
    // Sideways into an upright frame: the middle stays, not the edges.
    const c = coverCrop(2048, 1536, 812, 1015);
    expect(c.h).toBeCloseTo(1536, 0);
    expect(c.x + c.w / 2).toBeCloseTo(1024, 0);
  });
});

describe("fitting a title on the border", () => {
  const measure = (s) => [...s].length * 10;
  it("leaves short ones alone and cuts long ones with an ellipsis", () => {
    expect(fitText("Sam's 21st", 200, measure)).toBe("Sam's 21st");
    expect(fitText("A very long roll name indeed", 100, measure)).toBe("A very lo…");
  });
  it("never splits an emoji", () => {
    const out = fitText("🎉🎉🎉🎉🎉🎉🎉", 40, measure);
    expect(out).toBe("🎉🎉🎉…");
  });
});
