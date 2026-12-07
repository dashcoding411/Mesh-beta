// History API router. Overlay routes (profile, post, player) get their own
// URL but keep the underlying page mounted, so Back returns to it intact.

import { useSyncExternalStore } from "react";
import { siteOrigin } from "./native";

/** Where the address points: a page, read from the path (matchPage). */
export interface Page {
  tab: "home" | "messages" | "account" | "auth" | "welcome";
  section?: string;
  view?: string;
  id?: string | null;
  gatheringId?: string;
  groupId?: string;
  profileTab?: string;
  doc?: string;
  mode?: string;
  notFound?: boolean;
}

/** Something shown over the page (a profile, a post, the player), with its own address. */
export interface Overlay {
  overlay: "user" | "post" | "watch";
  id?: string;
  handle?: string;
}

/** The current address: path, query, and for an overlay, the page underneath. */
export interface Location {
  path: string;
  query: URLSearchParams;
  bg: string | null;
}

type HistoryState = { depth?: number; bg?: string } | null;

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

if (typeof window !== "undefined") window.addEventListener("popstate", emit);

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

const historyState = (): HistoryState => window.history.state as HistoryState;
const depth = () => historyState()?.depth || 0;

/**
 * navigate("/messages")                       push a page
 * navigate("/@ana", { overlay: true })        push an overlay over the current page
 * navigate("/search?q=x", { replace: true })  update without a new history entry
 */
export function navigate(to: string, { replace = false, overlay = false }: { replace?: boolean; overlay?: boolean } = {}): void {
  const here = window.location.pathname + window.location.search;
  if (to === here && !overlay) return;
  const bg = overlay ? historyState()?.bg || here : null;
  const state = { depth: replace ? depth() : depth() + 1, ...(bg ? { bg } : {}) };
  if (replace) window.history.replaceState(state, "", to);
  else window.history.pushState(state, "", to);
  emit();
}

/** Swap the address for an equivalent one, keeping history state (overlay background, depth). */
export function replacePath(to: string): void {
  window.history.replaceState(window.history.state, "", to);
  emit();
}

/** history.back() within the app, else navigate to `fallback`. */
export function goBack(fallback = "/"): void {
  if (depth() > 0) window.history.back();
  else navigate(fallback, { replace: true });
}

let cache: { key: string; value: Location | null } = { key: "", value: null };

function read(): Location {
  const { pathname, search } = window.location;
  const bg = historyState()?.bg || null;
  const key = pathname + search + "|" + (bg || "");
  if (cache.key !== key) {
    cache = { key, value: { path: pathname, query: new URLSearchParams(search), bg } };
  }
  return cache.value as Location;
}

export function useLocation(): Location {
  return useSyncExternalStore(subscribe, read, read);
}

// Routes

type Route<T> = [RegExp, (m: RegExpMatchArray) => T];

const OVERLAYS: Route<Overlay>[] = [
  // Profiles are /@handle; /u/<uid> still works for older links.
  [/^\/@([a-z0-9_]{3,30})$/i, (m) => ({ overlay: "user", handle: m[1].toLowerCase() })],
  [/^\/u\/([^/]+)$/, (m) => ({ overlay: "user", id: decodeURIComponent(m[1]) })],
  [/^\/p\/([^/]+)$/, (m) => ({ overlay: "post", id: decodeURIComponent(m[1]) })],
  [/^\/watch\/([^/]+)$/, (m) => ({ overlay: "watch", id: decodeURIComponent(m[1]) })],
];

const PAGES: Route<Page>[] = [
  [/^\/$/, () => ({ tab: "home", section: "foryou" })],
  // Home shows the people you follow now; old Following links land there.
  [/^\/following$/, () => ({ tab: "home", section: "foryou" })],
  [/^\/flicks(?:\/([^/]+))?$/, (m) => ({ tab: "home", section: "flicks", id: m[1] || null })],
  [/^\/news\/desk$/, () => ({ tab: "home", section: "news", view: "desk" })],
  [/^\/news\/write\/([^/]+)$/, (m) => ({ tab: "home", section: "news", view: "write", id: decodeURIComponent(m[1]) })],
  [/^\/news(?:\/([^/]+))?$/, (m) => ({ tab: "home", section: "news", id: m[1] ? decodeURIComponent(m[1]) : null })],
  [/^\/circles(?:\/([^/]+))?$/, (m) => ({ tab: "home", section: "circles", id: m[1] || null })],
  [/^\/gatherings\/([^/]+)$/, (m) => ({ tab: "home", section: "circles", gatheringId: m[1] })],
  [/^\/search$/, () => ({ tab: "home", section: "search" })],
  [/^\/whats-on$/, () => ({ tab: "home", section: "whatson" })],
  [/^\/rolls(?:\/([^/]+))?$/, (m) => ({ tab: "home", section: "rolls", id: m[1] ? decodeURIComponent(m[1]) : null })],
  [/^\/welcome$/, () => ({ tab: "welcome" })],
  [/^\/help(?:\/([a-z0-9-]+))?$/, (m) => ({ tab: "home", section: "help", id: m[1] || null })],
  [/^\/how-mesh-works$/, () => ({ tab: "home", section: "how" })],
  // Saved lives on your profile now; old links land there.
  [/^\/saved$/, () => ({ tab: "account", view: "profile", profileTab: "saved" })],
  [/^\/notifications$/, () => ({ tab: "home", section: "notifications" })],
  [/^\/leaderboard$/, () => ({ tab: "home", section: "leaderboard" })],
  [/^\/leaderboard\/g\/([^/]+)$/, (m) => ({ tab: "home", section: "leaderboard", groupId: decodeURIComponent(m[1]) })],
  [/^\/messages(?:\/([^/]+))?$/, (m) => ({ tab: "messages", id: m[1] || null })],
  [/^\/account$/, () => ({ tab: "account", view: "profile" })],
  [/^\/account\/settings$/, () => ({ tab: "account", view: "settings" })],
  [/^\/account\/brick$/, () => ({ tab: "account", view: "brick" })],
  [/^\/account\/moderation$/, () => ({ tab: "account", view: "moderation" })],
  [/^\/account\/archive$/, () => ({ tab: "account", view: "archive" })],
  [/^\/account\/ads$/, () => ({ tab: "account", view: "ads" })],
  [/^\/account\/family$/, () => ({ tab: "account", view: "family" })],
  [/^\/account\/week$/, () => ({ tab: "account", view: "week" })],
  [/^\/account\/stats$/, () => ({ tab: "account", view: "stats" })],
  [/^\/legal(?:\/([a-z]+))?$/, (m) => ({ tab: "account", view: "legal", doc: m[1] || "privacy" })],
  [/^\/(login|signup)$/, (m) => ({ tab: "auth", mode: m[1] })],
];

export function matchPage(path: string): Page {
  for (const [re, make] of PAGES) {
    const m = path.match(re);
    if (m) return make(m);
  }
  return { tab: "home", section: "foryou", notFound: true };
}

export function matchOverlay(path: string): Overlay | null {
  for (const [re, make] of OVERLAYS) {
    const m = path.match(re);
    if (m) return make(m);
  }
  return null;
}

export function resolve(loc: Location): { page: Page; overlay: Overlay | null; bgQuery?: URLSearchParams } {
  const overlay = matchOverlay(loc.path);
  if (!overlay) return { page: matchPage(loc.path), overlay: null };
  const bgPath = (loc.bg || "/").split("?")[0];
  return { page: matchPage(bgPath), overlay, bgQuery: new URLSearchParams((loc.bg || "").split("?")[1] || "") };
}

/** Log-in or sign-up URL that returns to the current page. */
export function authPath(mode: "login" | "signup"): string {
  const { pathname, search } = window.location;
  if (/^\/(login|signup)$/.test(pathname)) return `/${mode}${search}`;
  const here = pathname + search;
  return here === "/" ? `/${mode}` : `/${mode}?next=${encodeURIComponent(here)}`;
}

/** Where to land after signing in: `next` if it's a page on Mesh, else the current page. */
export function afterAuthPath(): string {
  const { pathname, search } = window.location;
  if (!/^\/(login|signup)$/.test(pathname)) return pathname + search;
  return safeNext(new URLSearchParams(search).get("next"));
}

/**
 * A `next` path only if it stays on this site. Parsed as a URL, since
 * browsers read "/\evil.com" (and "//evil.com") as another site.
 */
export function safeNext(next: string | null | undefined, origin: string = window.location.origin): string {
  if (!next || !next.startsWith("/") || /[\\\s]/.test(next)) return "/";
  try {
    const url = new URL(next, origin);
    return url.origin === origin ? url.pathname + url.search + url.hash : "/";
  } catch {
    return "/";
  }
}

export function postUrl(post: string | { id: string }): string {
  const id = typeof post === "string" ? post : post.id;
  return `${siteOrigin()}/p/${encodeURIComponent(id)}`;
}
