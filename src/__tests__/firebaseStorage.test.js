// @vitest-environment jsdom
// Firebase mustn't wait on IndexedDB, which can stop answering on an iPhone
// (lib/withoutIndexedDB.ts). These run Firebase's real code against an
// IndexedDB that never answers.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteApp, initializeApp } from "firebase/app";
import { CustomProvider, getToken, initializeAppCheck } from "firebase/app-check";
import { withoutIndexedDB } from "@/lib/withoutIndexedDB";
import { keepToken, keptToken } from "@/lib/botCheckToken";

const HOUR = 3_600_000;

describe("Firebase on a phone whose IndexedDB has stopped answering", () => {
  let app;
  let opened;
  beforeEach(() => {
    opened = [];
    class Broken { open(name) { opened.push(name); return {}; } }
    vi.stubGlobal("indexedDB", new Broken());
    app = initializeApp({ apiKey: "k", appId: "1:1:web:1", projectId: "demo" });
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await deleteApp(app);
  });

  it("doesn't wait for its usage counter, so a sign-in can be renewed", async () => {
    const heartbeat = withoutIndexedDB(() => app.container.getProvider("heartbeat").getImmediate());
    expect(await heartbeat.getHeartbeatsHeader()).toBe("");
    expect(opened).toEqual([]);
  });

  it("doesn't wait for the bot check, so requests go through", async () => {
    const check = withoutIndexedDB(() => initializeAppCheck(app, {
      provider: new CustomProvider({ getToken: async () => ({ token: "t", expireTimeMillis: Date.now() + HOUR }) }),
      isTokenAutoRefreshEnabled: false,
    }));
    expect((await getToken(check)).token).toBe("t");
    expect((await getToken(check, true)).token).toBe("t");
    expect(opened).toEqual([]);
  });

  it("leaves IndexedDB as it was for everything else", () => {
    expect(() => withoutIndexedDB(() => { throw new Error("no"); })).toThrow("no");
    indexedDB.open("shots");
    expect(opened).toEqual(["shots"]);
    expect(Object.hasOwn(indexedDB, "open")).toBe(false);
  });
});

describe("the bot check's token", () => {
  beforeEach(() => localStorage.clear());

  it("is used again on the next visit, in the first half of its life", () => {
    const from = 1_000_000;
    keepToken({ token: "t", issuedAtTimeMillis: from, expireTimeMillis: from + HOUR });
    expect(keptToken(from + HOUR / 4)?.token).toBe("t");
    expect(keptToken(from + HOUR / 2)).toBe(null); // Firebase would renew it straight away
    expect(keptToken(from - 1)).toBe(null); // the clock has gone back
  });

  it("is asked for again if it can't be read", () => {
    expect(keptToken()).toBe(null);
    localStorage.setItem("mesh:bot-check", "{nonsense");
    expect(keptToken()).toBe(null);
  });
});
