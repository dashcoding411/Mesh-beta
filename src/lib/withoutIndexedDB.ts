/**
 * Runs `work` with IndexedDB refusing to open, for code that would otherwise
 * keep something there and wait on it.
 *
 * On an iPhone, IndexedDB can stop answering once a page has been left (the
 * phone locked, say) and come back to. Firebase waits for it before sending
 * anything, so the whole of Mesh would freeze: nothing loading, nothing
 * saving. Given no IndexedDB as it starts, Firebase does without for the rest
 * of the visit (tested in firebaseStorage.test.js).
 */
export function withoutIndexedDB<T>(work: () => T): T {
  let idb: { open?: unknown } | undefined;
  try {
    idb = globalThis.indexedDB as unknown as { open?: unknown };
  } catch { /* blocked already */ }
  if (!idb) return work();
  // Its own `open`, in front of the real one until it's taken off again.
  Object.defineProperty(idb, "open", {
    configurable: true,
    value: () => { throw new Error("IndexedDB isn't used for this."); },
  });
  try {
    return work();
  } finally {
    delete idb.open;
  }
}
