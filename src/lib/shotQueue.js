// The queue roll shots are saved through (lib/data/rolls.js), kept apart from
// Firebase so it can be tested on its own.

/**
 * Runs jobs one at a time, in the order they were added. A job that fails
 * for a reason that may pass (no connection at a party is the usual one)
 * waits and is tried again, once per entry in `waits`, before it's given up
 * on; any other failure gives up at once. A photo is only lost after that.
 *
 *   run(item)        does the work; rejects to fail
 *   retryable(err)   whether that failure is worth another try
 *   waits            how long to wait before each further try, in ms
 *   pause(ms)        the wait itself (it may end early, e.g. back online)
 *   onChange(state)  { saving, waiting }: jobs not yet done, and whether the
 *                    one in hand is waiting to be tried again
 */
export function createQueue({ run, retryable, waits, pause, onChange }) {
  const jobs = [];
  let busy = false;
  let waiting = false;
  const report = () => onChange({ saving: jobs.length, waiting });

  async function drain() {
    if (busy) return;
    busy = true;
    while (jobs.length) {
      const job = jobs[0];
      try {
        await run(job.item);
        jobs.shift();
      } catch (err) {
        if (retryable(err) && job.tries < waits.length) {
          waiting = true;
          report();
          await pause(waits[job.tries++]);
          waiting = false;
          continue;
        }
        jobs.shift();
        job.onFail?.(err);
      }
      report();
    }
    busy = false;
  }

  return {
    /** Adds a job. `onFail(err)` is called if it's given up on. */
    add(item, onFail) {
      jobs.push({ item, onFail, tries: 0 });
      report();
      drain();
    },
  };
}
