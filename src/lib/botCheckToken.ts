// The bot check's token (App Check, src/firebase.js), kept on this device so
// the next visit starts with one instead of waiting for reCAPTCHA again.
// Firebase would keep it in IndexedDB, which can freeze Mesh on an iPhone
// (lib/withoutIndexedDB.ts).

export interface BotCheckToken {
  token: string;
  issuedAtTimeMillis: number;
  expireTimeMillis: number;
}

const KEY = "mesh:bot-check";

/** The token from last time, if it's in the first half of its life: Firebase renews one older than that. */
export function keptToken(now: number = Date.now()): BotCheckToken | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) || "null") as BotCheckToken | null;
    if (!kept?.token) return null;
    const { issuedAtTimeMillis: from, expireTimeMillis: to } = kept;
    return from <= now && now < from + (to - from) / 2 ? kept : null;
  } catch {
    return null;
  }
}

export function keepToken({ token, issuedAtTimeMillis, expireTimeMillis }: BotCheckToken): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ token, issuedAtTimeMillis, expireTimeMillis }));
  } catch { /* storage blocked: the next visit asks again */ }
}
