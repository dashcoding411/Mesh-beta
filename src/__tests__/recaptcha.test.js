import { afterEach, describe, expect, it, vi } from "vitest";
import { recaptchaReady } from "@/lib/recaptcha";

// A page with no reCAPTCHA yet: records the script Mesh adds.
function page() {
  const added = [];
  vi.stubGlobal("document", {
    createElement: () => ({}),
    head: { appendChild: (script) => added.push(script) },
  });
  return added;
}

// What reCAPTCHA puts on the page: `ready` runs its callback once it's ready.
const loaded = (isReady = true) => ({ ready: (callback) => { if (isReady) callback(); } });

describe("recaptchaReady", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("loads reCAPTCHA Enterprise and says when it's ready", async () => {
    const added = page();
    const result = recaptchaReady(true);
    expect(added).toHaveLength(1);
    expect(added[0].src).toBe("https://www.google.com/recaptcha/enterprise.js?render=explicit");
    vi.stubGlobal("grecaptcha", { enterprise: loaded() });
    added[0].onload();
    await expect(result).resolves.toBe(true);
  });

  it("uses reCAPTCHA already on the page instead of loading it again", async () => {
    const added = page();
    vi.stubGlobal("grecaptcha", { enterprise: loaded() });
    await expect(recaptchaReady(true)).resolves.toBe(true);
    expect(added).toHaveLength(0);
  });

  it("loads the v3 script when that's the provider", async () => {
    const added = page();
    const result = recaptchaReady(false);
    expect(added[0].src).toBe("https://www.google.com/recaptcha/api.js?render=explicit");
    vi.stubGlobal("grecaptcha", loaded());
    added[0].onload();
    await expect(result).resolves.toBe(true);
  });

  it("gives up when the script is blocked", async () => {
    const added = page();
    const result = recaptchaReady(true);
    added[0].onerror();
    await expect(result).resolves.toBe(false);
  });

  it("gives up when the script loads but reCAPTCHA isn't there", async () => {
    const added = page();
    const result = recaptchaReady(true);
    added[0].onload();
    await expect(result).resolves.toBe(false);
  });

  it("gives up when reCAPTCHA never gets ready, rather than waiting forever", async () => {
    vi.useFakeTimers();
    const added = page();
    const result = recaptchaReady(true, 10_000);
    vi.stubGlobal("grecaptcha", { enterprise: loaded(false) });
    added[0].onload();
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(result).resolves.toBe(false);
  });
});
