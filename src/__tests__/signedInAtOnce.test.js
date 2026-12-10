// Mesh opens signed in without waiting for Google (lib/signedInAtOnce.ts).
// These run Firebase's real code, so they notice if it changes inside.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let lookUp; // what Google says about the sign-in
vi.stubGlobal("fetch", (...args) => lookUp(...args));
const { deleteApp, initializeApp } = await import("firebase/app");
const { initializeAuth } = await import("firebase/auth");
const { checkSignIn, signedInAtOnce } = await import("@/lib/signedInAtOnce");

const kept = {
  uid: "ana", emailVerified: false, isAnonymous: false, providerData: [], apiKey: "k", appName: "[DEFAULT]",
  createdAt: "1", lastLoginAt: "1",
  stsTokenManager: { refreshToken: "r", accessToken: "a", expirationTime: Date.now() + 3_600_000 },
};
/** A phone with a sign-in kept on it. */
class Phone {
  static type = "LOCAL";
  type = "LOCAL";
  async _isAvailable() { return true; }
  async _get() { return kept; }
  async _set() {}
  async _remove() {}
  _addListener() {}
  _removeListener() {}
}
const answers = (status, body) => async () => new Response(JSON.stringify(body), { status });

describe("opening Mesh on a phone you're signed in on", () => {
  let app;
  let auth;
  beforeEach(() => {
    lookUp = () => new Promise(() => {}); // no signal
    app = initializeApp({ apiKey: "k", projectId: "demo" });
    auth = initializeAuth(app, { persistence: Phone });
    signedInAtOnce(auth);
  });
  afterEach(() => deleteApp(app));

  it("doesn't wait for signal", async () => {
    await auth.authStateReady();
    expect(auth.currentUser?.uid).toBe("ana");
  });

  it("then finds out what's changed", async () => {
    await auth.authStateReady();
    lookUp = answers(200, { users: [{ localId: "ana", emailVerified: true }] });
    await checkSignIn(auth, auth.currentUser);
    expect(auth.currentUser.emailVerified).toBe(true);
  });

  it("then signs out if the account's been closed", async () => {
    for (const why of ["USER_DISABLED", "USER_NOT_FOUND", "TOKEN_EXPIRED", "INVALID_ID_TOKEN"]) {
      await auth.authStateReady();
      const user = auth.currentUser;
      lookUp = answers(400, { error: { code: 400, message: why } });
      await expect(checkSignIn(auth, user)).rejects.toThrow();
      expect(auth.currentUser).toBe(null);
      await deleteApp(app);
      app = initializeApp({ apiKey: "k", projectId: "demo" });
      auth = initializeAuth(app, { persistence: Phone });
      signedInAtOnce(auth);
    }
  });

  it("but not just because Google can't be reached, or has a bad moment", async () => {
    await auth.authStateReady();
    lookUp = async () => { throw new TypeError("Failed to fetch"); };
    await expect(checkSignIn(auth, auth.currentUser)).rejects.toThrow();
    lookUp = answers(503, { error: { code: 503, message: "UNAVAILABLE" } });
    await expect(checkSignIn(auth, auth.currentUser)).rejects.toThrow();
    expect(auth.currentUser?.uid).toBe("ana");
  });
});
