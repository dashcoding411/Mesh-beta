import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createVault, inMemory } from "@/lib/shots/vault";
import { createSaver, Refused } from "@/lib/shots/saver";

const bytes = (...n) => new Uint8Array(n).buffer;
const shot = (id, over = {}) => ({
  id, uid: "me", rollId: "roll1", takenAt: Date.now(), flash: true, mirrored: false, mono: false, stage: "taken", ...over,
});
const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

// A phone's storage that outlasts Mesh: the same place, handed to a new vault.
const lastingPlace = () => ({ ...inMemory(), lasting: true });
const hung = () => ({
  lasting: true,
  put: () => new Promise(() => {}), list: () => new Promise(() => {}), read: () => new Promise(() => {}), remove: () => new Promise(() => {}),
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("where unsaved shots are kept", () => {
  it("keeps a shot with its picture, moves it along, and lets it go", async () => {
    const vault = createVault([lastingPlace()]);
    expect(await vault.keep(shot("a"), { frame: bytes(1, 2) })).toBe(true);
    expect(new Uint8Array(await vault.read("a", "frame"))).toEqual(new Uint8Array([1, 2]));
    await vault.keep(shot("a", { stage: "developed" }), { photo: bytes(3), thumb: bytes(4) });
    expect(await vault.read("a", "frame")).toBe(null);
    expect((await vault.list()).shots).toMatchObject([{ id: "a", stage: "developed" }]);
    await vault.drop("a");
    expect((await vault.list()).shots).toEqual([]);
  });

  it("falls back when a phone's storage stops answering, and says if that won't outlast Mesh", async () => {
    const vault = createVault([hung(), lastingPlace(), inMemory()], { patience: 1000 });
    const kept = vault.keep(shot("a"), { frame: bytes(1) });
    await settle(1000);
    expect(await kept).toBe(true);
    // It isn't waited on again for a minute.
    expect(await vault.keep(shot("b"), { frame: bytes(2) })).toBe(true);
    expect((await vault.list()).all).toBe(false);

    const bad = createVault([hung(), inMemory()], { patience: 1000 });
    const risky = bad.keep(shot("c"), { frame: bytes(1) });
    await settle(1000);
    expect(await risky).toBe(false);
  });

  it("doesn't leave someone waiting on a place that's slow", async () => {
    const vault = createVault([hung(), lastingPlace(), inMemory()], { patience: 3000, hurry: 400 });
    const kept = vault.keep(shot("a"), { frame: bytes(1) });
    await settle(400);
    expect(await kept).toBe(true);
    await settle(5000); // and the slow one giving up later changes nothing
    expect((await vault.list()).shots).toMatchObject([{ id: "a" }]);
  });

  it("waits for a slow place rather than use one that won't last", async () => {
    const slow = lastingPlace();
    const { put } = slow;
    slow.put = async (...args) => { await new Promise((r) => setTimeout(r, 2000)); return put(...args); };
    const vault = createVault([hung(), slow, inMemory()], { patience: 3000, hurry: 400 });
    const kept = vault.keep(shot("a"), { frame: bytes(1) });
    await settle(2400);
    expect(await kept).toBe(true);
    expect(await slow.list()).toHaveLength(1);
  });

  it("says when there's nowhere to keep it", async () => {
    const full = { ...lastingPlace(), put: async () => { throw new Error("QuotaExceededError"); } };
    await expect(createVault([full, full]).keep(shot("a"), { frame: bytes(1) })).rejects.toThrow("nowhere");
  });

  it("uses a full phone's next place, and lists each shot once, as far along as it got", async () => {
    const first = lastingPlace();
    const second = lastingPlace();
    const vault = createVault([first, second]);
    await vault.keep(shot("a"), { frame: bytes(1) });
    first.put = async () => { throw new Error("QuotaExceededError"); };
    await vault.keep(shot("a", { stage: "developed" }), { photo: bytes(2) });
    expect((await vault.list()).shots).toMatchObject([{ id: "a", stage: "developed" }]);
    expect(new Uint8Array(await vault.read("a", "photo"))).toEqual(new Uint8Array([2]));
  });

  it("never says a picture is gone when it just couldn't ask", async () => {
    const vault = createVault([hung(), inMemory()], { patience: 1000 });
    const read = vault.read("a", "frame").catch((err) => err.name);
    await settle(1000);
    expect(await read).toBe("SlowError");
  });

  it("doesn't bring back a shot that was let go while a place wasn't answering", async () => {
    const flaky = lastingPlace();
    const vault = createVault([flaky]);
    await vault.keep(shot("a"), { frame: bytes(1) });
    const { remove } = flaky;
    flaky.remove = async () => { throw new Error("no"); };
    await vault.drop("a");
    flaky.remove = remove;
    expect((await vault.list()).shots).toEqual([]);
    await settle();
    expect(await flaky.list()).toEqual([]);
  });
});

// A saver whose steps can be made to fail, over storage that lasts.
function setup({ place = lastingPlace(), fail = {}, who = () => "me", lanes, waits = [1000, 2000, 4000] } = {}) {
  const log = [];
  const rolls = new Map(); // id -> shot, as saved
  const refused = [];
  const discarded = [];
  const step = (name, result) => async (s) => {
    log.push(`${name} ${s.id}`);
    const f = fail[name]?.[s.id];
    if (f === "hang") return new Promise(() => {});
    if (typeof f === "number" && f > 0) { fail[name][s.id] -= 1; throw new Error("no connection"); }
    if (f instanceof Error) throw f;
    return result(s);
  };
  const saver = createSaver({
    vault: createVault([place, inMemory()]),
    waits,
    lanes,
    onRefused: (s, err) => refused.push(`${s.id}: ${err.message}`),
    steps: {
      who,
      develop: step("develop", () => ({ photo: bytes(9), thumb: bytes(8), width: 1536, height: 2048 })),
      check: step("check", () => {}),
      upload: step("upload", (s) => ({ url: `r/${s.id}`, thumb: `t/${s.id}` })),
      file: step("file", (s) => { rolls.set(s.id, s); }),
      discard: (s) => discarded.push(s.url || s.id),
    },
  });
  return { saver, place, log, rolls, refused, discarded, take: (id, over) => saver.add(shot(id, over), bytes(1, 2, 3)) };
}

describe("saving shots", () => {
  it("develops, uploads and files every one, then lets it go", async () => {
    const t = setup();
    for (const id of ["a", "b", "c", "d", "e"]) await t.take(id);
    await settle();
    expect([...t.rolls.keys()].sort()).toEqual(["a", "b", "c", "d", "e"]);
    expect(t.rolls.get("a")).toMatchObject({ url: "r/a", thumb: "t/a", width: 1536, height: 2048 });
    expect(t.saver.state()).toEqual({ shots: [], waiting: false, problem: null, atRisk: false });
    expect(await t.place.list()).toEqual([]);
  });

  it("says a shot is taken only once it's kept", async () => {
    const place = lastingPlace();
    const order = [];
    const { put } = place;
    place.put = async (...args) => { await new Promise((r) => setTimeout(r, 200)); order.push("kept"); return put(...args); };
    const t = setup({ place });
    const taken = t.take("a").then(() => order.push("taken"));
    await settle(200);
    await taken;
    expect(order.slice(0, 2)).toEqual(["kept", "taken"]);
  });

  it("keeps trying with no connection, for as long as it takes", async () => {
    const t = setup({ fail: { upload: { a: 40 } } });
    await t.take("a");
    await settle();
    expect(t.saver.state()).toMatchObject({ waiting: true, problem: { message: "no connection" }, shots: [{ id: "a", stage: "developed" }] });
    await settle(10 * 60_000);
    expect(t.rolls.has("a")).toBe(true);
    expect(t.log.filter((l) => l === "develop a")).toHaveLength(1); // not done over again
    expect(t.log.filter((l) => l === "check a")).toHaveLength(1);
    expect(t.log.filter((l) => l === "upload a")).toHaveLength(41);
  });

  it("tries again straight away when it's woken (back online, or Mesh reopened)", async () => {
    const t = setup({ fail: { upload: { a: 1 } }, waits: [3_600_000] });
    await t.take("a");
    await settle(1000);
    expect(t.rolls.has("a")).toBe(false);
    t.saver.wake();
    await settle();
    expect(t.rolls.has("a")).toBe(true);
  });

  it("one that's stuck doesn't hold up the rest", async () => {
    const t = setup({ fail: { upload: { a: "hang", b: 99 } } });
    for (const id of ["a", "b", "c", "d"]) await t.take(id);
    await settle();
    expect([...t.rolls.keys()].sort()).toEqual(["c", "d"]);
  });

  it("survives Mesh being closed at any point", async () => {
    for (const at of ["develop", "check", "upload", "file"]) {
      const place = lastingPlace();
      const before = setup({ place, fail: { [at]: { a: "hang" } } });
      await before.take("a");
      await settle();
      expect(before.rolls.size).toBe(0);
      // Mesh is closed and opened again: a new saver, the same phone.
      const after = setup({ place });
      expect(after.saver.state().shots).toEqual([]);
      await after.saver.wake();
      await settle();
      expect(after.rolls.get("a")).toMatchObject({ id: "a", url: "r/a" });
      expect(await place.list()).toEqual([]);
    }
  });

  it("keeps a photo that can't be checked yet, and refuses one that isn't allowed", async () => {
    const t = setup({ fail: { check: { a: 2, b: new Refused("Not allowed.") } } });
    await t.take("a");
    await t.take("b");
    await settle(5000);
    expect([...t.rolls.keys()]).toEqual(["a"]);
    expect(t.refused).toEqual(["b: Not allowed."]);
    expect(t.log).not.toContain("upload b");
  });

  it("leaves one that's unlikely to go better a while, rather than sending it over and over", async () => {
    const t = setup({ fail: { upload: { a: Object.assign(new Error("full"), { retryable: false }) } } });
    await t.take("a");
    await settle(9 * 60_000);
    expect(t.log.filter((l) => l === "upload a")).toHaveLength(1);
    await settle(2 * 60_000);
    expect(t.log.filter((l) => l === "upload a")).toHaveLength(2);
  });

  it("never saves a shot as someone else who's signed in since", async () => {
    let who = "me";
    let finish;
    const place = lastingPlace();
    const saved = [];
    const saver = createSaver({
      vault: createVault([place]),
      waits: [1000],
      steps: {
        who: () => who,
        develop: async () => ({ photo: bytes(9), thumb: bytes(8), width: 3, height: 4 }),
        check: () => new Promise((r) => { finish = r; }),
        upload: async (s) => { saved.push(s.id); return { url: "x" }; },
        file: async (s) => { saved.push(s.id); },
        discard: () => {},
      },
    });
    await saver.add(shot("a"), bytes(1));
    await settle();
    who = "someone else";
    finish();
    await settle(60_000);
    await saver.wake();
    await settle(60_000);
    expect(saved).toEqual([]);
    expect(saver.state().shots).toEqual([]);
    expect(await place.list()).toHaveLength(1); // still here for when they're back
    who = "me";
    await saver.wake();
    await settle();
    finish();
    await settle();
    expect(saved).toEqual(["a", "a"]);
    expect(await place.list()).toEqual([]);
  });

  it("leaves another account's shots alone", async () => {
    const place = lastingPlace();
    await place.put(shot("theirs", { uid: "someone" }), { frame: bytes(1) });
    const t = setup({ place });
    await t.saver.wake();
    await settle();
    expect(t.log).toEqual([]);
    expect(await place.list()).toHaveLength(1);
  });

  it("gives up only when it's refused, says why, and removes what was uploaded", async () => {
    const t = setup({ fail: { file: { a: new Refused("The roll was deleted.") } } });
    await t.take("a");
    await t.take("b");
    await settle();
    expect(t.refused).toEqual(["a: The roll was deleted."]);
    expect(t.discarded).toEqual(["r/a"]);
    expect([...t.rolls.keys()]).toEqual(["b"]);
    expect(await t.place.list()).toEqual([]);
  });

  it("leaves a shot another tab has saved", async () => {
    const place = lastingPlace();
    const t = setup({ place });
    const read = place.read;
    place.read = async () => null;
    await t.take("a");
    await settle();
    expect(t.saver.state().shots).toEqual([]);
    expect(t.refused).toEqual([]);
    place.read = read;
  });

  it("forgets a left roll's shots, even one being uploaded", async () => {
    let finish;
    const t = setup();
    const place = t.place;
    await place.put(shot("old", { rollId: "left", uid: "me" }), { frame: bytes(1) });
    const held = setup({ place, fail: {} });
    held.saver.subscribe(() => {});
    const uploading = new Promise((r) => { finish = r; });
    const saver = createSaver({
      vault: createVault([place]),
      steps: {
        who: () => "me",
        develop: async () => ({ photo: bytes(9), thumb: bytes(8), width: 3, height: 4 }),
        check: async () => {},
        upload: async (s) => { await uploading; return { url: `r/${s.id}` }; },
        file: async () => { throw new Error("should never be filed"); },
        discard: (s) => t.discarded.push(s.url),
      },
    });
    await saver.wake();
    await settle();
    await saver.forget((s) => s.rollId === "left");
    finish();
    await settle();
    expect(t.discarded).toEqual(["r/old"]);
    expect(saver.state().shots).toEqual([]);
    expect(await place.list()).toEqual([]);
  });

  it("doesn't keep a shot on the phone for ever", async () => {
    const place = lastingPlace();
    await place.put(shot("old", { takenAt: Date.now() - 31 * 86_400_000 }), { frame: bytes(1) });
    const t = setup({ place });
    await t.saver.wake();
    await settle();
    expect(t.log).toEqual([]);
    expect(await place.list()).toEqual([]);
  });

  it("says so when a shot is only kept until Mesh closes", async () => {
    const t = setup({ place: { ...inMemory(), put: async () => { throw new Error("blocked"); } }, fail: { upload: { a: 1 } } });
    expect(await t.take("a")).toBe(false);
    await settle();
    expect(t.saver.state().atRisk).toBe(true);
    await settle(1000);
    expect(t.rolls.has("a")).toBe(true);
    expect(t.saver.state().atRisk).toBe(false);
  });
});
