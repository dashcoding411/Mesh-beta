// Helpers for the signed-in session (App.jsx): who you follow, what needs a
// confirmed email or phone, and how old a saved copy of your account can be.
import { fetchMyFollowingSet, fetchOwnProfile } from "@/data";

/**
 * Your own profile: null if this account hasn't made one yet, or undefined if
 * it couldn't be read. Those are different: someone on a bad connection isn't
 * new here, and mustn't be asked to sign up again.
 */
export async function ownProfile(uid) {
  try { return await fetchOwnProfile(uid); } catch { /* once more */ }
  await new Promise((resolve) => setTimeout(resolve, 1500));
  return fetchOwnProfile(uid).catch(() => undefined);
}

// Who you follow, from this device's copy while it still matches the count
// on your profile (it can run to hundreds of reads), and from the database
// at least once a day.
const FOLLOWING_FRESH_MS = 86400000;
export async function followingFor(uid, copy, profileP) {
  const key = `mesh:following-at:${uid}`;
  let at = 0;
  try { at = Number(localStorage.getItem(key)) || 0; } catch { /* storage blocked */ }
  const p = await profileP;
  if (Array.isArray(copy?.following) && p && Date.now() - at < FOLLOWING_FRESH_MS
    && (p.followingCount || 0) === copy.following.length) return copy.following;
  const list = await fetchMyFollowingSet().then((set) => [...set]).catch(() => null);
  if (list) try { localStorage.setItem(key, String(Date.now())); } catch { /* storage blocked */ }
  return list;
}

// What an account needs a confirmed email or phone for (needsAccount reasons).
export const NEEDS_CONTACT = new Set([
  "post", "repost", "follow people", "follow journalists", "message people", "reply to comments", "reply to stories",
  "echo stories", "reply to gatherings", "post in gatherings", "start a circle", "plan a gathering",
]);

// How old this device's copy of your account can be and still open Mesh.
export const ACCOUNT_COPY_MS = 30 * 24 * 3600e3;
