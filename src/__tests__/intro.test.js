import { describe, expect, it } from "vitest";
import { ALONG, PICTURES, STOPS } from "@/features/onboarding/story.js";
import { about, lands, standing } from "@/features/onboarding/phone.js";
import { isLight } from "@/lib/native.js";

const shade = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [hi, lo] = [shade(a), shade(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

describe("the intro's story", () => {
  const parts = STOPS.filter((s) => s.name);

  it("covers every part of Mesh, once each, between a first and a last screen", () => {
    expect(parts.map((s) => s.name)).toEqual(["Rolls", "Home", "Flicks", "News", "Circles", "Gatherings", "Messages", "Brick mode"]);
    expect(STOPS[0].name || STOPS.at(-1).name).toBeUndefined();
    expect(new Set(STOPS.map((s) => s.id)).size).toBe(STOPS.length);
  });

  it("has a picture for every screen it shows", () => {
    for (const s of STOPS) for (const id of s.screens) expect(PICTURES[id], `${s.id}: ${id}`).toBeTruthy();
  });

  it("explains each part in three steps short enough for one line on a phone, each pointing at its picture", () => {
    for (const s of parts) {
      expect(s.line.length, s.line).toBeLessThanOrEqual(38);
      expect(s.steps).toHaveLength(3);
      for (const { says, at: [x, y], screen = 0 } of s.steps) {
        expect(says.length, says).toBeLessThanOrEqual(38);
        expect(s.screens[screen], says).toBeTruthy();
        expect(x >= -10 && x <= 310 && y > 0 && y < 650, says).toBe(true);
      }
    }
  });

  it("keeps its words readable on every page colour (WCAG AA)", () => {
    for (const s of STOPS) expect(contrast(s.page, s.ink), s.id).toBeGreaterThanOrEqual(4.5);
  });

  it("gives the status bar words that read on every page colour", () => {
    for (const s of STOPS) expect(isLight(s.page), s.id).toBe(contrast(s.page, "#000000") > contrast(s.page, "#ffffff"));
  });
});

describe("the intro's phone", () => {
  it("comes back to where it started after a whole turn, and shows its back after half of one", () => {
    const rest = standing(ALONG, 0, 0.3, 0.1), whole = standing(ALONG, -Math.PI * 2, 0.3, 0.1), half = standing(ALONG, -Math.PI, 0, 0);
    whole.forEach((v, i) => expect(v).toBeCloseTo(rest[i], 6));
    expect(half[8]).toBeCloseTo(-1, 6); // the screen's own direction now points away
  });

  it("turns about the axle, so points on it stay put", () => {
    const m = about([...ALONG, 0], 1.1), p = [ALONG[0] * 50, ALONG[1] * 50];
    expect(m[0] * p[0] + m[3] * p[1]).toBeCloseTo(p[0], 6);
    expect(m[1] * p[0] + m[4] * p[1]).toBeCloseTo(p[1], 6);
  });

  it("knows where a spot on the phone lands on the page, bigger when it's nearer", () => {
    const flat = standing(ALONG, 0, 0, 0);
    expect(lands(flat, [100, 40, 0], 3, [0, 0, 0])).toEqual([100, 40]);
    const [near] = lands(flat, [0, 0, 0], 3, [30, 0, 40]), [far] = lands(flat, [0, 0, 0], 3, [30, 0, -40]);
    expect(near).toBeGreaterThan(90);
    expect(far).toBeLessThan(90);
  });
});
