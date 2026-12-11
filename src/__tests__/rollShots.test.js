// How many of your 27 shots on a roll are gone: known at once wherever it
// can be, so nobody waits for signal to take a photo.
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

// The server's answer, when a test gives it.
let serverSays;
vi.mock("firebase/firestore", async (original) => ({
  ...(await original()),
  onSnapshot: (_doc, _options, next) => {
    serverSays = (count) => next({ metadata: { fromCache: false, hasPendingWrites: false }, data: () => ({ count }) });
    return () => {};
  },
}));
vi.mock("@/data/core.js", async (original) => ({ ...(await original()), me: () => "me" }));

const { listenMyShots, noneUsedYet } = await import("@/data/rollShots.js");

describe("how many shots you've used", () => {
  beforeEach(() => store.clear());

  it("waits for the server on a roll this phone knows nothing about", () => {
    const heard = [];
    listenMyShots("roll1", (n) => heard.push(n));
    expect(heard).toEqual([]);
    serverSays(3);
    expect(heard).toEqual([3]);
  });

  it("is none, at once, on a roll you've just started or joined", () => {
    const heard = [];
    noneUsedYet("roll1");
    listenMyShots("roll1", (n) => heard.push(n));
    expect(heard).toEqual([0]);
  });

  it("goes by the server if you'd joined before, on another phone", () => {
    const heard = [];
    noneUsedYet("roll1");
    listenMyShots("roll1", (n) => heard.push(n));
    serverSays(12);
    expect(heard).toEqual([0, 12]);
  });

  it("doesn't start again when you leave and come back", () => {
    listenMyShots("roll1", () => {});
    serverSays(9);
    const heard = [];
    noneUsedYet("roll1");
    listenMyShots("roll1", (n) => heard.push(n));
    expect(heard).toEqual([9]);
  });
});
