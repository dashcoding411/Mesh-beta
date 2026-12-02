import { createElement, lazy } from "react";

/**
 * A page whose code is its own file, fetched the first time it's needed,
 * like React.lazy, with two additions: `preload()` fetches it ahead of time,
 * and once it has arrived it renders straight away, so opening it never
 * flashes an empty screen.
 */
export function lazyPage(load) {
  let mod = null;
  let pending = null;
  const preload = () => {
    pending ||= load().then(
      (m) => { mod = m; return m; },
      (err) => { pending = null; throw err; },
    );
    return pending;
  };
  const Lazy = lazy(preload);
  const Page = (props) => createElement(mod ? mod.default : Lazy, props);
  Page.preload = preload;
  return Page;
}

/**
 * Fetches pages one at a time while the browser is idle, so they're ready
 * before anyone taps. Skipped on a slow connection or with Data Saver on.
 * Returns a function that stops it.
 */
export function preloadWhenIdle(pages) {
  const conn = typeof navigator !== "undefined" ? navigator.connection : null;
  if (conn?.saveData || /2g$/.test(conn?.effectiveType || "")) return () => {};
  const idle = (fn) => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 3000 }) : window.setTimeout(fn, 300));
  let stopped = false;
  let i = 0;
  const next = () => {
    if (stopped || i >= pages.length) return;
    const page = pages[i++];
    idle(() => { if (!stopped) page.preload().catch(() => {}).finally(next); });
  };
  // The first screen settles before anything else downloads.
  const start = window.setTimeout(next, 1000);
  return () => { stopped = true; window.clearTimeout(start); };
}
