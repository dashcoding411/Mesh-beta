import { initializeApp } from "firebase/app";
import {
  browserLocalPersistence, browserPopupRedirectResolver, browserSessionPersistence, connectAuthEmulator, indexedDBLocalPersistence,
  initializeAuth,
} from "firebase/auth";
import { connectFirestoreEmulator, initializeFirestore } from "firebase/firestore";
import { keepToken, keptToken } from "@/lib/botCheckToken";
import { isNativeApp } from "@/lib/native";
import { recaptchaReady } from "@/lib/recaptcha";
import { signedInAtOnce } from "@/lib/signedInAtOnce";
import { steadyConnection } from "@/lib/steadyConnection";
import { within } from "@/lib/within";
import { withoutIndexedDB } from "@/lib/withoutIndexedDB";

// `npm run dev:local` tests against Firebase's emulators on this computer
// (docs/architecture.md), so nothing touches the real project.
const EMULATORS = import.meta.env.DEV && import.meta.env.VITE_EMULATORS === "on";

// Where Google and Apple sign-in run. On joinmesh.social it should be the
// site itself: Safari blocks the cross-site storage the firebaseapp.com
// helper needs, which makes sign-in slow, loses the result after a redirect,
// and breaks it in the iPhone home-screen app. Google's account picker also
// names this domain. Firebase Hosting serves the helper on our domain
// (/__/auth/handler), but Google has to allow it first: the OAuth web client
// in Google Cloud must list https://joinmesh.social/__/auth/handler (and the
// www one) as redirect URIs (done 7 October 2026). Elsewhere (local
// development, the web.app address) it stays on firebaseapp.com.
const SITE_AUTH = true;
const SITE_AUTH_HOSTS = ["joinmesh.social", "www.joinmesh.social"];
const FIREBASE_AUTH_DOMAIN = "mesh-a293c.firebaseapp.com";
const AUTH_DOMAIN = SITE_AUTH && typeof location !== "undefined" && SITE_AUTH_HOSTS.includes(location.hostname)
  ? location.hostname : FIREBASE_AUTH_DOMAIN;
/** Sign-in runs on this site, so a full-page redirect works in every browser. */
export const sameSiteAuth = AUTH_DOMAIN !== FIREBASE_AUTH_DOMAIN;

// Public client config; access control is in firestore.rules and storage.rules.
const firebaseConfig = {
  apiKey: "AIzaSyAjbyWWaYdJSdX4m3hTYcuhiroD_RHDiGI",
  authDomain: AUTH_DOMAIN,
  projectId: EMULATORS ? "demo-mesh" : "mesh-a293c",
  storageBucket: "mesh-a293c.firebasestorage.app",
  messagingSenderId: "173524995677",
  appId: "1:173524995677:web:5635f47444ad2a6edd47b4",
  // No measurementId: Mesh never uses Google Analytics.
};

const app = initializeApp(firebaseConfig);
// Firebase's own usage counter is kept in IndexedDB, and renewing a sign-in
// waits for it, which can freeze Mesh on an iPhone (lib/withoutIndexedDB.ts).
try {
  withoutIndexedDB(() => /** @type {any} */ (app).container.getProvider("heartbeat").getImmediate());
} catch { /* Firebase has changed inside: it'll use IndexedDB */ }

// App Check (reCAPTCHA Enterprise). The site key is public. Enforcement is
// configured in the console; set the key before enabling it.
const APP_CHECK_SITE_KEY = import.meta.env.VITE_APPCHECK_SITE_KEY || "6Lfc89ItAAAAAM_UoSuReQkPRwbkFe5m0KXcI7Rb";
const APP_CHECK_PROVIDER = import.meta.env.VITE_APPCHECK_PROVIDER || "enterprise"; // "enterprise" | "v3"

// The bot check is essential security, like signing in, so it runs for
// everyone (the privacy policy and cookie notice say so). It only runs on
// approved websites, so the iPhone app skips it; that will use App Attest once
// App Check is enforced.
//
// While App Check runs, every sign-in and database request waits for a
// reCAPTCHA token first, and loading reCAPTCHA takes a second or more
// (several in Safari and on a phone). So it starts a few seconds after Mesh
// is on screen (App.jsx), and the moment a sign-in page opens, so its token
// is ready by the time someone presses Log in (features/auth/AuthPage.jsx).
//
// Firebase loads reCAPTCHA with no time limit and no error handling: if the
// script is blocked (a content blocker, a privacy setting, a bad
// connection), every request waits on it forever. So Mesh loads it itself,
// with a limit (lib/recaptcha.ts), and only turns App Check on once
// reCAPTCHA is ready; if it never is, App Check stays off for the visit
// rather than freezing Mesh. Getting a token has a limit too, for a bad
// connection later on, and tokens are kept in local storage because
// IndexedDB, where Firebase would put them, can freeze on an iPhone.
// App Check isn't enforced yet, so requests without a token still go
// through (counted as unverified).
// How long a request waits for a token before going without.
const TOKEN_TIME = 8000;
/** @type {Promise<{ appCheck: import("firebase/app-check").AppCheck, getToken: typeof import("firebase/app-check").getToken } | null> | null} */
let appCheckStarting = null;
/**
 * Lets the security check start: a few seconds after Mesh is on screen, or
 * as a sign-in page opens. `warm` also fetches its first token straight
 * away (the sign-in pages), so pressing Log in doesn't wait for one.
 */
export function releaseAppCheck({ warm = false } = {}) {
  appCheckStarting ||= startAppCheck().catch((err) => {
    console.warn("App Check is off for this visit:", err);
    return null;
  });
  if (warm) appCheckStarting.then((started) => started?.getToken(started.appCheck).catch(() => {}));
}

async function startAppCheck() {
  if (!APP_CHECK_SITE_KEY || typeof window === "undefined" || isNativeApp || EMULATORS) return null;
  // Local dev uses a registered debug token from .env.local (dev builds only).
  if (import.meta.env.DEV && import.meta.env.VITE_APPCHECK_DEBUG_TOKEN) {
    self.FIREBASE_APPCHECK_DEBUG_TOKEN = import.meta.env.VITE_APPCHECK_DEBUG_TOKEN;
  }
  const enterprise = APP_CHECK_PROVIDER === "enterprise";
  const [ready, { initializeAppCheck, getToken, ReCaptchaV3Provider, ReCaptchaEnterpriseProvider }] = await Promise.all([
    recaptchaReady(enterprise),
    import("firebase/app-check"),
  ]);
  if (!ready) {
    console.warn("App Check is off for this visit: reCAPTCHA didn't load.");
    return null;
  }
  let first = true;
  class Provider extends (enterprise ? ReCaptchaEnterpriseProvider : ReCaptchaV3Provider) {
    async getToken() {
      const kept = first ? keptToken() : null;
      first = false;
      if (kept) return kept;
      const token = await within(TOKEN_TIME, super.getToken());
      keepToken(token);
      return token;
    }
  }
  const appCheck = withoutIndexedDB(() => initializeAppCheck(app, {
    provider: new Provider(APP_CHECK_SITE_KEY),
    isTokenAutoRefreshEnabled: true,
  }));
  return { appCheck, getToken };
}

// Without a popup/redirect resolver here. Given one, Firebase loads Google's
// sign-in frame and script on every page in Safari and on every phone, and
// holds back the signed-in user until they arrive (a second or more, longer
// in Safari). lib/auth.js passes the resolver only when someone signs in.
// The exception is arriving back from Google's page (the iPhone home-screen
// app signs in that way): then Firebase finishes the sign-in as it starts,
// so Mesh opens signed in, instead of opening signed out and reloading.
//
// M.A.T.H (Mesh added to an iPhone's home screen) never uses Firebase's
// redirect: Google comes back by Mesh's own route (lib/auth.js), and Apple
// sign-in is off. A Firebase redirect note left by an older version would
// send it through Firebase's hidden frame, which times out there ("Can't
// reach the network"), so it's cleared.
export const homeScreenIOS = (() => {
  try {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    return ios && (window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true);
  } catch { return false; }
})();
// Whether a signed-in account was stored when Mesh opened (M.A.T.H keeps it
// in local storage), for explaining an unexpected sign-out (lib/auth.js).
export const storedSignInAtStart = (() => {
  try { return Object.keys(localStorage).some((k) => k.startsWith("firebase:authUser:")); } catch { return false; }
})();
const returningFromSignIn = (() => {
  try {
    const notes = Object.keys(sessionStorage).filter((k) => k.startsWith("firebase:pendingRedirect"));
    if (homeScreenIOS) { notes.forEach((k) => sessionStorage.removeItem(k)); return false; }
    return notes.length > 0;
  } catch { return false; }
})();
// Sign-ins are kept in local storage, which is where lib/auth.js puts every
// new one (so all tabs share it). With IndexedDB first, as Firebase would
// have it, Safari moved each sign-in between the two as it happened, and
// IndexedDB is slow there. IndexedDB stays second so a sign-in an older
// version saved there is still found, and moved. In M.A.T.H it isn't
// touched at all: on iPhones a home-screen app's IndexedDB often stops
// answering after the app is left and reopened (as on the trip to Google),
// and Firebase then waits on it until sign-in fails as a network error.
export const auth = initializeAuth(app, {
  persistence: homeScreenIOS
    ? [browserLocalPersistence, browserSessionPersistence]
    : [browserLocalPersistence, indexedDBLocalPersistence, browserSessionPersistence],
  ...(returningFromSignIn ? { popupRedirectResolver: browserPopupRedirectResolver } : {}),
});
signedInAtOnce(auth);
steadyConnection(app, auth);
// Auto-detected long polling for proxies that break streaming.
export const db = initializeFirestore(app, {
  experimentalAutoDetectLongPolling: true,
  useFetchStreams: false,
});

if (EMULATORS) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8085);
}

// Storage is lazy-loaded (off on the Spark plan). The 8s retry cap applies
// to reads such as the availability probe.
let storageModule = null;
export function loadStorage() {
  storageModule ||= import("firebase/storage").then((mod) => {
    const storage = mod.getStorage(app);
    storage.maxOperationRetryTime = 8000;
    return { ...mod, storage };
  });
  return storageModule;
}
