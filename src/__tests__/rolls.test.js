import { describe, expect, it } from "vitest";
import { centreCrop } from "@/lib/camera/frame";
import { rng } from "@/lib/camera/stampLight";
import { segmentsFor, stampLayout, stampText, stampWidth } from "@/lib/camera/stamp";
import { countdownLabel, developChoices, developLabel, isDeveloped, isMember, nextDevelopAt, rollIdFromLink } from "@/data/rolls.js";

const at = (d, h, m = 0) => new Date(2026, 9, d, h, m).getTime();

describe("when a roll develops", () => {
  it("is the next 9am at least four hours away", () => {
    expect(nextDevelopAt(at(10, 20))).toBe(at(11, 9)); // Saturday 8pm, Sunday 9am
    expect(nextDevelopAt(at(11, 3))).toBe(at(11, 9)); // 3am after a party, the same morning
    expect(nextDevelopAt(at(11, 6))).toBe(at(12, 9)); // 6am, the next morning
    expect(nextDevelopAt(at(11, 10))).toBe(at(12, 9));
  });

  it("offers the next morning, the two after and a week on", () => {
    const c = developChoices(at(10, 20));
    expect(c).toEqual([at(11, 9), at(12, 9), at(13, 9), at(17, 9)]);
  });

  it("says when in words", () => {
    const now = at(10, 20);
    expect(developLabel(at(11, 9), now)).toBe("tomorrow at 9am");
    expect(developLabel(at(10, 21, 30), now)).toBe("today at 9:30pm");
    expect(developLabel(at(13, 9), now)).toBe("Tuesday at 9am");
    expect(countdownLabel(at(11, 9), now)).toBe("13h 0m");
    expect(countdownLabel(now + 30000, now)).toBe("under a minute");
    expect(countdownLabel(now + 5 * 86400000, now)).toBe("5 days");
  });

  it("knows who's in it and whether it has developed", () => {
    const roll = { members: ["a", "b"], developAt: { toMillis: () => at(11, 9) } };
    expect(isMember(roll, "a")).toBe(true);
    expect(isMember(roll, "c")).toBe(false);
    expect(isDeveloped(roll, at(11, 8, 59))).toBe(false);
    expect(isDeveloped(roll, at(11, 9))).toBe(true);
  });
});

describe("the date stamp and the crop", () => {
  it("random numbers are seedable and in range", () => {
    const a = rng(3);
    const b = rng(3);
    for (let i = 0; i < 100; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("stamps the date day, month, year with seven-segment digits", () => {
    expect(stampText(new Date(2027, 1, 17))).toBe("17 02 '27");
    expect(segmentsFor("8")).toBe("abcdefg");
    expect(segmentsFor("1")).toBe("bc");
    expect(segmentsFor("x")).toBe("");
  });

  it("lays the stamp out as leaning LED segments inside its box", () => {
    const { polys, width } = stampLayout("17 02 '27", 40);
    // 1 + 3, 6 + 5, the apostrophe, 5 + 3 segments.
    expect(polys).toHaveLength(2 + 3 + 6 + 5 + 1 + 5 + 3);
    for (const p of polys) {
      expect(p).toHaveLength(12);
      for (let i = 0; i < p.length; i += 2) {
        expect(p[i]).toBeGreaterThanOrEqual(0);
        expect(p[i]).toBeLessThanOrEqual(width + 1e-9);
        expect(p[i + 1]).toBeGreaterThanOrEqual(0);
        expect(p[i + 1]).toBeLessThanOrEqual(40);
      }
    }
    expect(stampWidth("17 02 '27", 80)).toBeCloseTo(width * 2);
    // Tiny readouts keep segments thick enough to see.
    const ys = stampLayout("8", 8, { stroke: 1.3 }).polys[0].filter((_, i) => i % 2);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(1.3);
  });

  it("crops the middle of the frame to the shape asked for", () => {
    expect(centreCrop(1920, 1080, 3 / 4)).toEqual({ x: 555, y: 0, w: 810, h: 1080 });
    expect(centreCrop(1080, 1920, 3 / 4)).toEqual({ x: 0, y: 240, w: 1080, h: 1440 });
  });
});

describe("roll links", () => {
  it("reads a pasted invite, alone or inside a message, and nothing else", () => {
    const here = "https://joinmesh.social";
    expect(rollIdFromLink("https://joinmesh.social/rolls/Ab12Cd34Ef56Gh78Ij90", here)).toBe("Ab12Cd34Ef56Gh78Ij90");
    expect(rollIdFromLink("join my roll! https://www.joinmesh.social/rolls/Ab12Cd34Ef56Gh78Ij90?invite=1 see you", here)).toBe("Ab12Cd34Ef56Gh78Ij90");
    expect(rollIdFromLink("/rolls/Ab12Cd34Ef56Gh78Ij90", here)).toBe("Ab12Cd34Ef56Gh78Ij90");
    expect(rollIdFromLink("http://localhost:5173/rolls/Ab12Cd34Ef56Gh78Ij90", "http://localhost:5173")).toBe("Ab12Cd34Ef56Gh78Ij90");
    expect(rollIdFromLink("https://evil.example/rolls/Ab12Cd34Ef56Gh78Ij90", here)).toBeNull();
    expect(rollIdFromLink("https://joinmesh.social/p/Ab12Cd34Ef56Gh78Ij90", here)).toBeNull();
    expect(rollIdFromLink("just some words", here)).toBeNull();
    expect(rollIdFromLink("", here)).toBeNull();
  });

  it("preview the same for every roll and stay out of search", async () => {
    const { describe: describePage, injectMeta } = await import("../../cloudflare/edge/src/worker.js");
    const env = { SITE: "https://joinmesh.social", FIREBASE_PROJECT: "x" };
    const meta = await describePage(env, "rolls", "abc");
    expect(meta.title).toBe("You're invited to a roll");
    const html = injectMeta("<html><head><title>Mesh</title></head><body></body></html>", { ...meta, url: "https://joinmesh.social/rolls/abc" }, env.SITE);
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).not.toContain("abc\" />");
  });
});
