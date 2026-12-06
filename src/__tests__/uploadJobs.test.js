import { afterEach, describe, expect, it, vi } from "vitest";
import { cancelUpload, currentUploads, dismissUpload, retryUpload, startUpload } from "@/features/composer/uploadJobs";

const settle = () => new Promise((r) => setTimeout(r, 0));
const only = () => currentUploads().at(-1);

afterEach(() => { for (const j of currentUploads()) dismissUpload(j.id); });

describe("uploading in the background", () => {
  it("shows progress, then the post once it's live", async () => {
    let finish;
    startUpload({ label: "Flick", run: (progress) => { progress(40); return new Promise((r) => { finish = r; }); } });
    await settle();
    expect(only()).toMatchObject({ state: "uploading", progress: 40, label: "Flick" });
    finish({ id: "p1", kind: "short" });
    await settle();
    expect(only()).toMatchObject({ state: "done", progress: 100, post: { id: "p1" } });
  });

  it("says why it failed, and tries again from where it got to", async () => {
    let uploaded = false;
    let tries = 0;
    const run = vi.fn(async () => {
      tries += 1;
      uploaded = true; // the video went up the first time
      if (tries === 1) throw new Error("Check your connection and try again.");
      return { id: "p2" };
    });
    startUpload({ label: "Flick", run });
    await settle();
    expect(only()).toMatchObject({ state: "failed", error: "Check your connection and try again." });
    retryUpload(only().id);
    await settle();
    expect(only()).toMatchObject({ state: "done", post: { id: "p2" } });
    expect(uploaded).toBe(true);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("stops part-way when cancelled, and removes what went up", async () => {
    const cleanup = vi.fn();
    let signal;
    startUpload({ label: "Flick", cleanup, run: (_, s) => { signal = s; return new Promise(() => {}); } });
    await settle();
    const { id } = only();
    cancelUpload(id);
    expect(signal.aborted).toBe(true);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(currentUploads().some((j) => j.id === id)).toBe(false);
  });

  it("leaves a finished post alone when its card is closed", async () => {
    const cleanup = vi.fn();
    startUpload({ label: "Flick", cleanup, run: async () => ({ id: "p3" }) });
    await settle();
    cancelUpload(only().id); // the card's close button on a live post
    expect(cleanup).not.toHaveBeenCalled();
  });
});
