import { describe, expect, it } from "vitest";
import { createQueue } from "@/lib/shotQueue";

// A queue whose waits are instant, recording what it reports.
function setup({ fails = {}, retryable = () => true, waits = [1, 2, 3] } = {}) {
  const ran = [];
  const paused = [];
  const states = [];
  const failed = [];
  const tries = {};
  const q = createQueue({
    run: async (item) => {
      tries[item] = (tries[item] || 0) + 1;
      ran.push(item);
      if (tries[item] <= (fails[item] || 0)) throw Object.assign(new Error(`no ${item}`), { item });
    },
    retryable,
    waits,
    pause: async (ms) => { paused.push(ms); },
    onChange: (s) => states.push({ ...s }),
  });
  const add = (item) => q.add(item, (err) => failed.push(err.item));
  const settle = () => new Promise((r) => setTimeout(r, 10));
  return { add, ran, paused, states, failed, settle };
}

describe("the roll shot queue", () => {
  it("saves shots one at a time, in the order they were taken", async () => {
    const t = setup();
    t.add("a"); t.add("b"); t.add("c");
    await t.settle();
    expect(t.ran).toEqual(["a", "b", "c"]);
    expect(t.failed).toEqual([]);
    expect(t.states.at(-1)).toEqual({ saving: 0, waiting: false });
    // Everything still to save is counted, the one in hand included.
    expect(Math.max(...t.states.map((s) => s.saving))).toBe(3);
  });

  it("tries a shot again when the connection dropped, and keeps it", async () => {
    const t = setup({ fails: { a: 2 } });
    t.add("a"); t.add("b");
    await t.settle();
    expect(t.ran).toEqual(["a", "a", "a", "b"]); // b waits its turn behind a
    expect(t.paused).toEqual([1, 2]);
    expect(t.failed).toEqual([]);
    expect(t.states.some((s) => s.waiting)).toBe(true);
    expect(t.states.at(-1)).toEqual({ saving: 0, waiting: false });
  });

  it("gives a shot up only after every wait, then carries on with the rest", async () => {
    const t = setup({ fails: { a: 99 } });
    t.add("a"); t.add("b");
    await t.settle();
    expect(t.ran).toEqual(["a", "a", "a", "a", "b"]); // once, then once per wait
    expect(t.paused).toEqual([1, 2, 3]);
    expect(t.failed).toEqual(["a"]);
    expect(t.states.at(-1)).toEqual({ saving: 0, waiting: false });
  });

  it("doesn't retry a refusal", async () => {
    const t = setup({ fails: { a: 99 }, retryable: () => false });
    t.add("a"); t.add("b");
    await t.settle();
    expect(t.ran).toEqual(["a", "b"]);
    expect(t.paused).toEqual([]);
    expect(t.failed).toEqual(["a"]);
  });

  it("takes shots added while it's already working", async () => {
    const t = setup({ fails: { a: 1 } });
    t.add("a");
    await Promise.resolve();
    t.add("b");
    await t.settle();
    expect(t.ran).toEqual(["a", "a", "b"]);
    expect(t.states.at(-1)).toEqual({ saving: 0, waiting: false });
  });
});
