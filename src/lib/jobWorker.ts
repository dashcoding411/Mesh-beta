// A worker that does one kind of job, so heavy work doesn't hold up the page.
//
// There isn't always one to be had: the browser may be too old for the job,
// its script may not arrive, or it may stop answering. Then the job fails,
// and whoever wanted it done does it on the page instead. A worker that has
// failed isn't asked again for a while, longer each time.

type Answer<Done> = { done: Done } | { problem: string };

/**
 * On the page: `start` makes the worker (or throws, if this browser isn't up
 * to it), which then has `patience` seconds for each job. It does them one
 * at a time.
 */
export function jobWorker<Job, Done>(start: () => Worker, patience: number) {
  let worker: Worker | null = null;
  let rest = 30_000; // for how long to leave it, if it fails
  let backAt = 0;
  let queue: Promise<unknown> = Promise.resolve();

  function giveUp() {
    worker?.terminate();
    worker = null;
    backAt = Date.now() + rest;
    rest *= 4;
  }

  /** Starts it ahead of its first job. Returns whether there is one. */
  function warmUp(): boolean {
    if (!worker && Date.now() >= backAt) {
      try {
        worker = start();
        worker.onerror = giveUp; // its script couldn't be fetched, most likely
      } catch {
        backAt = Infinity;
      }
    }
    return !!worker;
  }

  /** Has a job done, handing over (rather than copying) what's in `transfer`. */
  function run(job: Job, transfer: Transferable[] = []): Promise<Done> {
    const turn = queue.then(() => runNow(job, transfer));
    queue = turn.catch(() => {});
    return turn;
  }

  function runNow(job: Job, transfer: Transferable[]): Promise<Done> {
    if (!warmUp()) return Promise.reject(new Error("There's no worker for that here."));
    const w = worker!;
    return new Promise((resolve, reject) => {
      let left = patience;
      const fail = (why: string) => {
        clearInterval(timer);
        giveUp();
        reject(new Error(why));
      };
      // Counted, so time the phone spent locked (when nothing runs) doesn't count.
      const timer = setInterval(() => { left -= 1; if (left <= 0) fail("The worker took too long."); }, 1000);
      w.onmessage = ({ data }: MessageEvent<Answer<Done>>) => {
        if ("problem" in data) return fail(data.problem);
        clearInterval(timer);
        w.onmessage = null;
        w.onerror = giveUp;
        resolve(data.done);
      };
      w.onerror = () => fail("The worker stopped.");
      w.postMessage(job, transfer);
    });
  }

  return { warmUp, run };
}

/** In the worker: does each job it's given. `work` resolves to its answer, and what in it to hand over rather than copy. */
export function doJobs<Job, Done>(work: (job: Job) => Promise<{ done: Done; transfer: Transferable[] }>): void {
  const page = self as unknown as Worker;
  page.onmessage = async ({ data }: MessageEvent<Job>) => {
    try {
      const { done, transfer } = await work(data);
      page.postMessage({ done }, transfer);
    } catch (err) {
      page.postMessage({ problem: String((err as Error | null)?.message || err) });
    }
  };
}
