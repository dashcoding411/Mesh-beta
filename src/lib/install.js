// Installing Mesh like an app. Android and desktop Chrome offer an install
// prompt, which is caught here so Mesh can show it from a button. iPhones
// have no prompt: people add Mesh from Safari's Share menu, and only then can
// it send notifications (Apple's rule for web apps).

import { useEffect, useState } from "react";
import { isNativeApp } from "./native";

let deferred = null;
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // Mesh shows its own button instead of the browser's banner
    deferred = e;
    emit();
  });
  window.addEventListener("appinstalled", () => { deferred = null; emit(); });
}

export function isIOS() {
  if (typeof navigator === "undefined") return false;
  // iPadOS reports itself as a Mac with a touch screen.
  const ua = navigator.userAgent;
  return /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
}

/** Running from the home screen or as an installed app (the iPhone app too). */
export function isStandalone() {
  if (typeof window === "undefined") return false;
  if (isNativeApp) return true;
  return window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

// Apps that open links in a browser of their own. Most say so by name; the
// rest say "wv" on Android, and on an iPhone leave out "Safari".
const OTHER_APP = /Instagram|FBAN|FBAV|FB_IAB|Messenger|Snapchat|TikTok|musical_ly|BytedanceWebview|LinkedInApp|Twitter|Line\/|; wv\)/i;

/**
 * Whether this is another app's own browser, where a link tapped in that app
 * opens. It has its own sign-in, Google won't sign anyone in there, and it
 * may not let a website use the camera.
 */
export function inAppBrowser() {
  if (typeof navigator === "undefined" || isStandalone()) return false;
  return OTHER_APP.test(navigator.userAgent) || (isIOS() && !/Safari\//.test(navigator.userAgent));
}

/** The browser to open Mesh in instead. */
export const ownBrowser = () => (isIOS() ? "Safari" : "Chrome");

/** "installed" | "prompt" (the browser can install it) | "ios" (show Share-menu steps) | "unavailable". */
export function installState() {
  if (isStandalone()) return "installed";
  if (deferred) return "prompt";
  if (isIOS()) return "ios";
  return "unavailable";
}

/** Shows the browser's install prompt. Resolves to true if installed. */
export async function promptInstall() {
  if (!deferred) return false;
  const e = deferred;
  deferred = null;
  emit();
  e.prompt();
  const choice = await e.userChoice.catch(() => null);
  return choice?.outcome === "accepted";
}

export function useInstallState() {
  const [state, setState] = useState(installState);
  useEffect(() => {
    const on = () => setState(installState());
    listeners.add(on);
    return () => listeners.delete(on);
  }, []);
  return state;
}
