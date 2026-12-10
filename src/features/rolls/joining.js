// Joining a roll when you're not signed in. Tapping "Sign up to join" or
// "Log in" on its invite is noted on this device, so that once you're in, by
// whichever way (Google's comes back to a different page), Mesh goes back to
// the roll and joins it.
const KEY = "mesh:join-roll";
const FOR_MS = 60 * 60_000;

export function noteJoining(rollId) {
  try { localStorage.setItem(KEY, JSON.stringify({ id: rollId, at: Date.now() })); } catch { /* storage blocked: they'll need the link again */ }
}

/** The roll someone set out to join in the last hour, or "". */
export function rollBeingJoined() {
  try {
    const { id, at } = JSON.parse(localStorage.getItem(KEY) || "{}");
    return id && Date.now() - at < FOR_MS ? id : "";
  } catch { return ""; }
}

export function doneJoining() {
  try { localStorage.removeItem(KEY); } catch { /* storage blocked */ }
}
