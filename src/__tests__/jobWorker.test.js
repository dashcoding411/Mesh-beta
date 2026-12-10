import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { jobWorker } from "@/lib/jobWorker";

class FakeWorker {
  jobs = [];
  ended = false;
  postMessage(job, transfer) { this.jobs.push({ job, transfer }); }
  terminate() { this.ended = true; }
  answer(data) { this.onmessage({ data }); }
}

describe("a worker that does a job for the page", () => {
  let made;
  const start = () => { const w = new FakeWorker(); made.push(w); return w; };
  const moment = () => vi.advanceTimersByTimeAsync(0);
  beforeEach(() => { made = []; vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("does one job after another", async () => {
    const helper = jobWorker(start, 3);
    expect(helper.warmUp()).toBe(true);
    const bytes = new ArrayBuffer(4);
    const first = helper.run({ n: 1 }, [bytes]);
    const second = helper.run({ n: 2 });
    await moment();
    expect(made[0].jobs).toEqual([{ job: { n: 1 }, transfer: [bytes] }]); // the second waits its turn
    made[0].answer({ done: "one" });
    expect(await first).toBe("one");
    await moment();
    made[0].answer({ done: "two" });
    expect(await second).toBe("two");
    expect(made[0].jobs[1]).toEqual({ job: { n: 2 }, transfer: [] });
    expect(made).toHaveLength(1);
  });

  it("is left a while once it fails, stops or goes quiet", async () => {
    const ways = [
      (w) => w.answer({ problem: "no canvas" }),
      (w) => w.onerror(),
      () => vi.advanceTimersByTime(3000),
    ];
    for (const goWrong of ways) {
      made = [];
      const helper = jobWorker(start, 3);
      const job = helper.run({});
      const waiting = helper.run({});
      job.catch(() => {});
      waiting.catch(() => {});
      await moment();
      goWrong(made[0]);
      await expect(job).rejects.toThrow();
      await expect(waiting).rejects.toThrow();
      expect(made[0].ended).toBe(true);
      expect(helper.warmUp()).toBe(false);
      await expect(helper.run({})).rejects.toThrow();
      expect(made).toHaveLength(1);
      vi.advanceTimersByTime(30_000);
      const later = helper.run({});
      await moment();
      made[1].answer({ done: "better" });
      expect(await later).toBe("better");
    }
  });

  it("isn't there at all on a browser that can't", async () => {
    const helper = jobWorker(() => { throw new Error("too old"); }, 3);
    expect(helper.warmUp()).toBe(false);
    await expect(helper.run({})).rejects.toThrow();
  });
});
