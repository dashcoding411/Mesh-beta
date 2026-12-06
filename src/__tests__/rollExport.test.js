import { describe, expect, it } from "vitest";
import { exportName, exportWays, inParts, shareFiles, slug } from "@/features/rolls/rollExport";

describe("roll photo file names", () => {
  it("makes a plain name from the roll's title", () => {
    expect(slug("Sam's 21st!")).toBe("sams-21st");
    expect(slug("  O-Week  night 2 ")).toBe("o-week-night-2");
    expect(slug("Café déjà vu")).toBe("cafe-deja-vu");
    expect(slug("🎉🎉")).toBe("roll");
    expect(slug("")).toBe("roll");
    expect(slug("x".repeat(80))).toHaveLength(40);
    expect(slug(`${"a".repeat(39)} b`)).toBe("a".repeat(39)); // no dash left at the end
  });

  it("numbers photos so they sort in order", () => {
    expect(exportName("Sam's 21st", 3, 27)).toBe("sams-21st-03.jpg");
    expect(exportName("Sam's 21st", 3, 7)).toBe("sams-21st-03.jpg");
    expect(exportName("Sam's 21st", 12, 143)).toBe("sams-21st-012.jpg");
    expect(exportName("Sam's 21st", 1350, 1350)).toBe("sams-21st-1350.jpg");
  });
});

describe("splitting a big selection", () => {
  it("keeps the order and fills each part", () => {
    expect(inParts([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(inParts([1, 2], 40)).toEqual([[1, 2]]);
    expect(inParts([], 40)).toEqual([]);
  });
});

describe("how photos leave on each device", () => {
  it("uses the share sheet to save on an iPhone, and downloads elsewhere", () => {
    expect(exportWays({ ios: true, canShare: true })).toEqual({ save: "sheet", share: true });
    expect(exportWays({ ios: false, canShare: true })).toEqual({ save: "download", share: true });
    expect(exportWays({ ios: false, canShare: false })).toEqual({ save: "download", share: false });
    // An iPhone browser with no share sheet for files still gets a download.
    expect(exportWays({ ios: true, canShare: false })).toEqual({ save: "download", share: false });
  });
});

describe("the share sheet", () => {
  const withShare = async (share, run) => {
    const had = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    Object.defineProperty(globalThis, "navigator", { value: { share }, configurable: true });
    try { return await run(); } finally { if (had) Object.defineProperty(globalThis, "navigator", had); else delete globalThis.navigator; }
  };
  const named = (name) => Object.assign(new Error(name), { name });

  it("hands over the files alone, and says how it went", async () => {
    let got;
    expect(await withShare(async (data) => { got = data; }, () => shareFiles(["f1", "f2"]))).toBe("shared");
    expect(got).toEqual({ files: ["f1", "f2"] });
    expect(await withShare(async () => { throw named("AbortError"); }, () => shareFiles([]))).toBe("dismissed");
    expect(await withShare(async () => { throw named("NotAllowedError"); }, () => shareFiles([]))).toBe("blocked");
    await expect(withShare(async () => { throw named("DataError"); }, () => shareFiles([]))).rejects.toThrow("DataError");
  });
});
