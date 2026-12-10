// Opening Mesh already signed in, without waiting on the network.
//
// Firebase keeps a sign-in on the device, but asks Google whether it's still
// good before saying who's signed in, so Mesh would sit on its loading screen
// for that long every time it's opened: a third of a second at best, and
// seconds on a phone with bad signal. Here it's believed straight away and
// checked just after (checkSignIn). Nothing is less safe for it: every
// request is still checked by the database's own rules, and an account that
// has been closed is still signed out.
import { signOut, type Auth, type User } from "firebase/auth";

interface Inside {
  reloadAndSetCurrentUserOrClear?: (user: User) => Promise<void>;
  directlySetCurrentUser?: (user: User) => Promise<void>;
}

/** To be called as soon as `auth` is made. (If Firebase changes inside, it waits as it always did.) */
export function signedInAtOnce(auth: Auth): void {
  const inside = auth as Auth & Inside;
  const set = inside.directlySetCurrentUser;
  if (!set || !inside.reloadAndSetCurrentUserOrClear) return;
  inside.reloadAndSetCurrentUserOrClear = (user) => set.call(auth, user);
}

/** Checks that the sign-in Mesh opened with is still good, and signs out if it isn't. */
export async function checkSignIn(auth: Auth, user: User): Promise<void> {
  try {
    await user.reload(); // signs out by itself if the account is closed, or the sign-in has been ended
  } catch (err) {
    if ((err as { code?: string }).code === "auth/invalid-user-token" && auth.currentUser === user) await signOut(auth);
    throw err;
  }
}
