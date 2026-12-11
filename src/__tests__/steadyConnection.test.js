// @vitest-environment jsdom
// Firestore restarts its connection each time it's told of a token, which
// sends anything being saved twice (lib/steadyConnection.ts). These run
// Firebase's real code, so they fail if an update changes how it listens.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteApp, initializeApp } from "firebase/app";
import { CustomProvider, getToken, initializeAppCheck } from "firebase/app-check";
import { initializeAuth, inMemoryPersistence } from "firebase/auth";
import { disableNetwork, initializeFirestore } from "firebase/firestore";

// Whether something's being saved, and what's waiting for it.
let saving;
let held;
vi.mock("@/lib/saves", () => ({ afterSaves: (task) => (saving ? held.push(task) : task()) }));

const { steadyConnection } = await import("@/lib/steadyConnection");

let app;
let auth;
beforeEach(async () => {
  saving = false;
  held = [];
  app = initializeApp({ apiKey: "k", appId: "1:1:web:1", projectId: "demo" });
  auth = initializeAuth(app, { persistence: inMemoryPersistence });
  await auth.authStateReady();
  steadyConnection(app, auth);
});
afterEach(() => deleteApp(app));

const part = (name) => app.container.getProvider(name).getImmediate({ optional: true });

/** Firebase saying who's signed in, with which token. */
async function announce(uid, accessToken) {
  auth.currentUser = uid && { uid, stsTokenManager: { accessToken }, _startProactiveRefresh() {}, _stopProactiveRefresh() {} };
  auth.notifyAuthListeners();
  await new Promise((resolve) => setTimeout(resolve)); // it tells everyone a moment later
}

describe("a sign-in token", () => {
  let heard;
  beforeEach(async () => {
    heard = [];
    part("auth-internal").addAuthTokenListener((token) => heard.push(token));
    await announce(null);
    await announce("sam", "one");
    expect(heard).toEqual([null, "one"]);
  });

  it("isn't passed on again when the sign-in is only checked", async () => {
    await announce("sam", "one");
    await announce("sam", "one");
    expect(heard).toEqual([null, "one"]);
  });

  it("is passed on when it's renewed", async () => {
    await announce("sam", "two");
    expect(heard).toEqual([null, "one", "two"]);
  });

  it("waits for saves to finish when it's renewed", async () => {
    saving = true;
    await announce("sam", "two");
    expect(heard).toEqual([null, "one"]);
    held.forEach((task) => task());
    expect(heard).toEqual([null, "one", "two"]);
  });

  it("never waits when someone signs in or out", async () => {
    saving = true;
    await announce(null);
    await announce("alex", "theirs");
    expect(heard).toEqual([null, "one", null, "theirs"]);
  });
});

describe("Firestore", () => {
  it("hears about sign-ins this way", async () => {
    const listen = vi.spyOn(part("auth-internal"), "addAuthTokenListener");
    await disableNetwork(initializeFirestore(app, {})); // starts it, without going online
    expect(listen).toHaveBeenCalledOnce();
  });

  it("hears about the bot check this way, after any saves", async () => {
    // Only a bot check that started first, as on the sign-in pages: Firebase
    // loses track of who's listening when it starts.
    const botCheck = initializeAppCheck(app, {
      provider: new CustomProvider({ getToken: async () => ({ token: "t", expireTimeMillis: Date.now() + 3_600_000 }) }),
      isTokenAutoRefreshEnabled: false,
    });
    await disableNetwork(initializeFirestore(app, {}));
    saving = true;
    await getToken(botCheck);
    expect(held).toHaveLength(1);
  });
});
