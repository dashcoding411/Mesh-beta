// Reloading Mesh into a new version by itself. Each deploy replaces Mesh's
// files, so a page left open across one finds the parts it hasn't loaded yet
// gone, and only a reload gets them.

const ENTRY = /\/assets\/index-[\w-]+\.js/;

const NOT_LOADED = /dynamically imported module|module script|Failed to fetch|Unable to preload/i;
/** Whether an error is some of Mesh's code not arriving: the connection dropped, or Mesh has been updated. */
export const codeMissing = (err: unknown): boolean => NOT_LOADED.test(String((err as Error | null)?.message || err));

// Entry script of the running build; absent in dev.
const running = typeof document !== "undefined"
  ? document.querySelector('script[type="module"][src*="/assets/index-"]')?.getAttribute("src")?.match(ENTRY)?.[0]
  : null;

/** Whether there's a newer Mesh than the one running. */
export async function newVersionReady(): Promise<boolean> {
  if (!running) return false;
  const html = await fetch("/", { cache: "no-store" }).then((r) => (r.ok ? r.text() : "")).catch(() => "");
  const latest = html.match(ENTRY)?.[0];
  return !!latest && latest !== running;
}

let holds = 0;
let waiting = false;

/** Stops Mesh reloading by itself (someone's in the middle of something) until the returned function is called. */
export function holdReload(): () => void {
  holds += 1;
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    holds -= 1;
    if (!holds && waiting) reload();
  };
}

// At most once a minute, so a file that's really missing can't loop; that
// case reaches ErrorBoundary, which offers the reload instead.
const RELOADED_KEY = "mesh:reloaded-for-update";

function reload(): boolean {
  waiting = holds > 0;
  if (waiting) return false;
  try {
    if (Date.now() - (Number(sessionStorage.getItem(RELOADED_KEY)) || 0) < 60_000) return false;
    sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
  } catch { /* storage blocked: reload anyway */ }
  window.location.reload();
  return true;
}

let checking: Promise<boolean> | null = null;
/**
 * For when some of Mesh's code didn't arrive. If there's a new version, that's
 * why, and Mesh reloads into it. If it's only the connection, reloading would
 * lose the page for nothing. Resolves to whether it's reloading.
 */
export function reloadIfNew(): Promise<boolean> {
  checking ||= newVersionReady().then((ready) => ready && reload()).finally(() => { checking = null; });
  return checking;
}

if (typeof window !== "undefined") window.addEventListener("vite:preloadError", () => { reloadIfNew(); });
