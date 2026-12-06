// For tests that check code is quick enough. Vitest runs every test file at
// once, so on a busy machine the clock on the wall also counts the time other
// programs had the processor, and these tests used to fail now and then. So
// they time work instead: the time this thread spent running the code. The
// fastest of a few tries leaves out the rest of the noise, while a real
// slowdown (a regex that backtracks, say) makes every try slow.

/** Milliseconds this thread has spent working (the whole process before Node 23.9). */
function workTime() {
  const { user, system } = process.threadCpuUsage ? process.threadCpuUsage() : process.cpuUsage();
  return (user + system) / 1000;
}

/**
 * Times `work(n)` for n = 1, 2, 3... up to `tries` times, stopping once a try
 * takes less than `limit` ms of work. Returns the fastest try in ms.
 */
export function fastestRun(work, { limit, tries }) {
  let fastest = Infinity;
  for (let n = 1; n <= tries && fastest >= limit; n++) {
    const start = workTime();
    work(n);
    fastest = Math.min(fastest, workTime() - start);
  }
  return fastest;
}
