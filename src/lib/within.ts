/** Something took too long to answer (see `within`). */
export class SlowError extends Error {
  constructor() {
    super("That's taking too long.");
    this.name = "SlowError";
  }
}

/**
 * `work`, unless it hasn't finished after `ms`: then a SlowError. The work
 * itself isn't stopped. For things that can wait forever, as Firestore's
 * writes do with no connection.
 *
 * Counted in short ticks rather than by the clock, so time Mesh spent
 * suspended (the phone locked), when nothing runs, doesn't count.
 */
export function within<T>(ms: number, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const tick = Math.min(ms, 500);
    let left = ms;
    const timer = setInterval(() => {
      left -= tick;
      if (left > 0) return;
      clearInterval(timer);
      reject(new SlowError());
    }, tick);
    work.then(resolve, reject).finally(() => clearInterval(timer));
  });
}
