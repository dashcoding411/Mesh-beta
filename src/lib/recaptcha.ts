// Loads Google's reCAPTCHA for the bot check (App Check, src/firebase.js).
// Firebase loads it with no time limit and no error handling, so a blocked
// script would leave every request waiting on it forever. This gives up
// instead, and Firebase reuses what it loaded.

type ReCaptcha = { ready: (callback: () => void) => void };
type ReCaptchaGlobal = ReCaptcha & { enterprise?: ReCaptcha };

const SCRIPT = {
  enterprise: "https://www.google.com/recaptcha/enterprise.js?render=explicit",
  v3: "https://www.google.com/recaptcha/api.js?render=explicit",
};

/**
 * Loads reCAPTCHA (Enterprise, or v3) and waits until it's ready. Resolves
 * true, or false if the script fails to load or isn't ready within `waitMs`.
 * Uses one already on the page rather than loading it twice.
 */
export function recaptchaReady(enterprise: boolean, waitMs = 10_000): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), waitMs);
    const done = (ok: boolean) => {
      clearTimeout(timer);
      resolve(ok);
    };
    const api = (): ReCaptcha | undefined => {
      const g = (globalThis as { grecaptcha?: ReCaptchaGlobal }).grecaptcha;
      return enterprise ? g?.enterprise : g;
    };
    const whenReady = () => {
      try {
        api()?.ready(() => done(true));
      } catch {
        done(false);
      }
    };
    if (api()) {
      whenReady();
      return;
    }
    const script = document.createElement("script");
    script.src = enterprise ? SCRIPT.enterprise : SCRIPT.v3;
    script.async = true;
    script.onload = () => (api() ? whenReady() : done(false));
    script.onerror = () => done(false);
    document.head.appendChild(script);
  });
}
