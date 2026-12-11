// Firestore can send a save twice, and the rules refuse the second copy
// (lib/saves.ts). Nobody should be told something failed when it worked.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = new Map(); // what's saved, by path
const unreadable = new Set(); // paths the rules won't let us look at
let happens; // what becomes of a save: takes what would save it
let looks; // how many times Mesh looked

const refusal = () => Object.assign(new Error("no"), { code: "permission-denied" });
const refused = async () => { throw refusal(); };
/** It arrives, but its answer is lost, so it's sent again and refused. */
const sentTwice = async (arrive) => { arrive(); throw refusal(); };

vi.mock("firebase/firestore", async (original) => {
  const real = await original();
  // The server fills in its own clock, counts and lists.
  const filledIn = (value) => (value instanceof real.FieldValue ? "filled in" : value);
  const fill = (data) => Object.fromEntries(Object.entries(data).map(([k, v]) => [k, filledIn(v)]));
  const set = (ref, data) => server.set(ref.path, fill(data));
  const update = (ref, data) => server.set(ref.path, { ...server.get(ref.path), ...fill(data) });
  const remove = (ref) => server.delete(ref.path);
  return {
    ...real,
    doc: () => ({ path: `new/${server.size}` }),
    setDoc: (ref, data) => happens(() => set(ref, data)),
    updateDoc: (ref, data) => happens(() => update(ref, data)),
    deleteDoc: (ref) => happens(() => remove(ref)),
    writeBatch: () => {
      const todo = [];
      return {
        set: (ref, data) => todo.push(() => set(ref, data)),
        update: (ref, data) => todo.push(() => update(ref, data)),
        delete: (ref) => todo.push(() => remove(ref)),
        commit: () => happens(() => todo.forEach((change) => change())),
      };
    },
    getDocFromServer: async (ref) => {
      looks += 1;
      if (unreadable.has(ref.path)) throw refusal();
      return {
        metadata: { hasPendingWrites: false },
        exists: () => server.has(ref.path),
        data: () => server.get(ref.path),
        get: (path) => path.split(".").reduce((value, key) => value?.[key], server.get(ref.path)),
      };
    },
  };
});

const { GeoPoint, increment, serverTimestamp, Timestamp } = await import("firebase/firestore");
const { addDoc, afterSaves, arrayRemove, arrayUnion, deleteDoc, setDoc, updateDoc, writeBatch } = await import("@/lib/saves");

const ROLL = { path: "rolls/1" };
const PERSON = { path: "users/me" };

beforeEach(() => {
  server.clear();
  unreadable.clear();
  looks = 0;
  happens = async (arrive) => { arrive(); };
});

describe("a save that works", () => {
  it("is left alone", async () => {
    await setDoc(ROLL, { title: "Friday" });
    await updateDoc(ROLL, { title: "Saturday" });
    expect(server.get(ROLL.path)).toEqual({ title: "Saturday" });
    expect((await addDoc({}, { text: "hi" })).path).toBe("new/1");
    expect(server.get("new/1")).toEqual({ text: "hi" });
    await deleteDoc(ROLL);
    expect(server.has(ROLL.path)).toBe(false);
    expect(looks).toBe(0);
  });
});

describe("a save that arrived, but was sent twice and refused the second time", () => {
  beforeEach(() => { happens = sentTwice; });

  it("counts as saved: something new", async () => {
    await setDoc(ROLL, {
      title: "Friday", members: ["me"], place: new GeoPoint(-27.5, 153), developAt: Timestamp.fromMillis(5000),
      createdAt: serverTimestamp(), film: { kind: "mono", shots: 27 },
    });
    expect((await addDoc({}, { text: "hi", at: serverTimestamp() })).path).toBe("new/1");
  });

  it("counts as saved: a change", async () => {
    server.set(ROLL.path, { title: "Friday", settings: { open: true } });
    await updateDoc(ROLL, { title: "Saturday", changedAt: serverTimestamp() });
  });

  it("counts as saved: several changes at once, as in signing up", async () => {
    const batch = writeBatch({});
    batch.set({ path: "usernames/sam" }, { uid: "me" }).set(PERSON, { username: "sam", createdAt: serverTimestamp() });
    batch.delete({ path: "invites/me" });
    await batch.commit();
    expect(server.get("usernames/sam")).toEqual({ uid: "me" });
  });

  it("counts as done: deleting", async () => {
    server.set(ROLL.path, { title: "Friday" });
    await deleteDoc(ROLL);
  });

  it("goes by the changes it can look at", async () => {
    unreadable.add("users/them");
    const batch = writeBatch({});
    batch.set(ROLL, { title: "Friday" });
    batch.update({ path: "users/them" }, { followers: increment(1) });
    await batch.commit();
  });
});

describe("joining and leaving a list, sent twice", () => {
  beforeEach(() => { happens = refused; });

  it("counts as done if you're in it, or out of it", async () => {
    server.set(ROLL.path, { members: ["sam", "me"] });
    await updateDoc(ROLL, { members: arrayUnion("me") });
    await updateDoc(ROLL, { members: arrayRemove("alex") });
  });

  it("still fails otherwise", async () => {
    server.set(ROLL.path, { members: ["sam"] });
    await expect(updateDoc(ROLL, { members: arrayUnion("me") })).rejects.toThrow("no");
    await expect(updateDoc(ROLL, { members: arrayRemove("sam") })).rejects.toThrow("no");
  });
});

describe("a save that really was refused", () => {
  beforeEach(() => { happens = refused; });

  it("still fails when it isn't there", async () => {
    await expect(setDoc(ROLL, { title: "Friday" })).rejects.toMatchObject({ code: "permission-denied" });
    server.set(ROLL.path, { title: "Friday" });
    await expect(updateDoc(ROLL, { title: "Saturday" })).rejects.toThrow("no");
    await expect(deleteDoc(ROLL)).rejects.toThrow("no");
  });

  it("still fails when what's there is someone else's", async () => {
    server.set("usernames/sam", { uid: "them" });
    const batch = writeBatch({});
    batch.set({ path: "usernames/sam" }, { uid: "me" }).set(PERSON, { username: "sam" });
    await expect(batch.commit()).rejects.toThrow("no");
  });

  it("still fails when there's no telling", async () => {
    unreadable.add(ROLL.path);
    await expect(setDoc(ROLL, { title: "Friday" })).rejects.toThrow("no");
    // It was there before, and only the server knows what would have changed.
    server.set(PERSON.path, { seen: 1 });
    await expect(updateDoc(PERSON, { seen: serverTimestamp(), count: increment(1) })).rejects.toThrow("no");
  });

  it("isn't looked for when it failed for another reason", async () => {
    server.set(ROLL.path, { title: "Friday" });
    happens = async () => { throw Object.assign(new Error("offline"), { code: "unavailable" }); };
    await expect(setDoc(ROLL, { title: "Friday" })).rejects.toThrow("offline");
    expect(looks).toBe(0);
  });
});

describe("waiting for saves to finish", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** Two saves on their way, and how to answer each. */
  function twoSaves() {
    const answers = [];
    happens = () => new Promise((resolve, reject) => answers.push({ resolve, reject }));
    const saves = [setDoc(ROLL, { title: "Friday" }), setDoc(PERSON, { username: "sam" })];
    return { answers, saves };
  }

  it("isn't needed when there are none", () => {
    const task = vi.fn();
    afterSaves(task);
    expect(task).toHaveBeenCalledOnce();
  });

  it("lasts until the last one's answered, whatever the answer", async () => {
    const { answers, saves } = twoSaves();
    const task = vi.fn();
    afterSaves(task);
    answers[0].resolve();
    await saves[0];
    expect(task).not.toHaveBeenCalled();
    answers[1].reject(new Error("no"));
    await saves[1].catch(() => {});
    expect(task).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(60_000);
    expect(task).toHaveBeenCalledOnce();
  });

  it("gives up after a while, as a save with no signal can take all day", async () => {
    const { answers, saves } = twoSaves();
    const task = vi.fn();
    afterSaves(task, 5000);
    vi.advanceTimersByTime(4999);
    expect(task).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(task).toHaveBeenCalledOnce();
    answers.forEach((a) => a.resolve());
    await Promise.all(saves);
    expect(task).toHaveBeenCalledOnce();
  });
});
