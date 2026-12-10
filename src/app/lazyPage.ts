import { createElement, lazy, type ComponentType } from "react";
import { reloadIfNew } from "./reload";

type Module<P> = { default: ComponentType<P> };

/** A page made by lazyPage: a component that can also be fetched ahead. */
export type LazyPage<P = Record<string, unknown>> = ComponentType<P> & { preload: () => Promise<Module<P>> };

/**
 * A page whose code is its own file, fetched the first time it's needed,
 * like React.lazy, with two additions: `preload()` fetches it ahead of time,
 * and once it has arrived it renders straight away, so opening it never
 * flashes an empty screen.
 */
// Pages take any props, so the component type is deliberately loose here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyPage<P extends Record<string, any> = Record<string, any>>(load: () => Promise<Module<P>>): LazyPage<P> {
  let mod: Module<P> | null = null;
  let pending: Promise<Module<P>> | null = null;
  const preload = () => {
    pending ||= load().then(
      (m) => { mod = m; return m; },
      (err: unknown) => { pending = null; throw err; },
    );
    return pending;
  };
  // It didn't arrive: if Mesh is about to reload into a new version, the
  // page stays loading until it does, rather than flashing an error.
  const Lazy = lazy(() => preload().catch(async (err: unknown) => {
    if (await reloadIfNew()) return new Promise<never>(() => {});
    throw err;
  }));
  const Page = (props: P) => createElement((mod ? mod.default : Lazy) as ComponentType<P>, props);
  return Object.assign(Page, { preload });
}

type Connection = { saveData?: boolean; effectiveType?: string };

/**
 * Fetches pages one at a time while the browser is idle, so they're ready
 * before anyone taps. Skipped on a slow connection or with Data Saver on.
 * Returns a function that stops it.
 */
export function preloadWhenIdle(pages: Array<{ preload: () => Promise<unknown> }>): () => void {
  const conn = typeof navigator !== "undefined" ? (navigator as Navigator & { connection?: Connection }).connection : undefined;
  if (conn?.saveData || /2g$/.test(conn?.effectiveType || "")) return () => {};
  const idle = (fn: () => void) => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 3000 }) : window.setTimeout(fn, 300));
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
