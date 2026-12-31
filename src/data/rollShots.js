// Taking photos on a roll. Each is kept on the phone as it's taken, then
// saved in the background (lib/shots): this is the part that talks to Mesh's
// servers, and how many of someone's 27 are gone.
import {
  collection, doc, getDocFromServer, getDocsFromServer, increment, onSnapshot, query, serverTimestamp, Timestamp,
  where,
} from "firebase/firestore";
import { db } from "@/firebase";
import { backgroundTurn } from "@/lib/camera/flashSync";
import { checkFile } from "@/lib/safety/imageCheck";
import { writeBatch } from "@/lib/saves";
import { createSaver, Refused } from "@/lib/shots/saver";
import { createVault, placesHere } from "@/lib/shots/vault";
import { readSnapshot, saveSnapshot } from "@/lib/snapshot";
import { within } from "@/lib/within";
import { me, tsMillis } from "./core.js";
import { deleteInline } from "./posts.js";
import { deleteCloudMedia, uploadRollShot } from "./uploads.js";
import { myProfile } from "./users.js";

export const SHOTS_PER_PERSON = 27;
/** How long after a roll develops a photo taken in time can still be saved (and the rules). */
export const DAYS_TO_SAVE = 7;

const rollRef = (id) => doc(db, "rolls", id);
const photosOf = (id) => collection(db, "rolls", id, "photos");

/** Removes a photo's files, if they're yours. Best effort. */
export async function removeShotFiles({ url, thumb }) {
  for (const file of [url, thumb]) {
    if (!file) continue;
    await deleteCloudMedia(file);
    await deleteInline(file).catch(() => {});
  }
}

// Writes on their way, by shot. With no connection, Firestore's writes wait
// for one rather than failing, so a shot tried again waits for the same one.
const onTheWay = new Map();

function send(shot, authorName) {
  if (!onTheWay.has(shot.id)) {
    const { id, uid, rollId, url, thumb, width, height, takenAt } = shot;
    const batch = writeBatch(db);
    batch.set(doc(photosOf(rollId), id), {
      authorId: uid, authorName, url, ...(thumb ? { thumb } : {}), width, height,
      takenAt: Timestamp.fromMillis(takenAt), createdAt: serverTimestamp(),
    });
    batch.set(doc(db, "rolls", rollId, "shots", uid), { count: increment(1), last: id }, { merge: true });
    batch.update(rollRef(rollId), { photoCount: increment(1) });
    const sent = batch.commit().finally(() => onTheWay.delete(id));
    sent.catch(() => {}); // in case nobody's waiting by then
    onTheWay.set(id, sent);
  }
  return within(20_000, onTheWay.get(shot.id));
}

/** Adds a photo to its roll. */
async function file(shot) {
  const profile = await within(20_000, myProfile());
  if (!profile?.username) throw new Error("Your profile hasn't loaded yet.");
  try {
    await send(shot, profile.username);
  } catch (err) {
    if (err?.code !== "permission-denied") throw err;
    const why = await whyRefused(shot);
    if (why) throw why;
  }
  puzzles.delete(shot.id);
}

const puzzles = new Map(); // shot id -> times it's been refused for no reason we could find

/** Why the rules wouldn't take a photo: null if it's in the roll already. */
async function whyRefused({ id, uid, rollId }) {
  const ifAllowed = (read) => read.catch((err) => { if (err?.code === "permission-denied") return null; throw err; });
  const mine = await ifAllowed(getDocsFromServer(query(photosOf(rollId), where("authorId", "==", uid))));
  // It got there before: only the answer went missing.
  if (mine?.docs.some((d) => d.id === id && !d.metadata.hasPendingWrites)) return null;
  const snap = await getDocFromServer(rollRef(rollId));
  if (!snap.exists()) return new Refused("Its roll has been deleted.");
  const roll = snap.data();
  if (!roll.members?.includes(uid)) return new Refused(`You're not in "${roll.title}" any more.`);
  if (Date.now() > tsMillis(roll.developAt) + DAYS_TO_SAVE * 86_400_000) return new Refused(`"${roll.title}" developed more than ${DAYS_TO_SAVE} days ago.`);
  const used = await ifAllowed(getDocFromServer(doc(db, "rolls", rollId, "shots", uid)));
  if ((used?.data()?.count || 0) >= SHOTS_PER_PERSON) return new Refused(`You'd already used your ${SHOTS_PER_PERSON} shots on "${roll.title}".`);
  // It may be taken yet, so it's kept, and before long tried less often.
  const tries = (puzzles.get(id) || 0) + 1;
  puzzles.set(id, tries);
  return Object.assign(new Error(`Mesh couldn't add a photo to "${roll.title}".`), { retryable: tries < 5 });
}

// A flash can't light a photo until the phone has downloaded what finds the
// people in it (lib/camera/finder.ts). After this many tries with a connection,
// about four minutes, a shot's developed without it rather than kept waiting.
const TRIES_FOR_FLASH = 8;
const undeveloped = new Map(); // shot id -> tries

const refusalListeners = new Set();

const saver = createSaver({
  vault: createVault(placesHere()),
  onRefused: (shot, err) => refusalListeners.forEach((l) => l(err, shot)),
  steps: {
    who: () => me() || "",
    async develop({ id, flash, mirrored, mono, takenAt }, frame) {
      const { develop } = await import("@/lib/camera/develop");
      const tries = undeveloped.get(id) || 0;
      try {
        return await develop(frame, { flash, mirrored, mono, date: new Date(takenAt) }, { makeDo: tries >= TRIES_FOR_FLASH });
      } catch (err) {
        if (navigator.onLine) undeveloped.set(id, tries + 1);
        throw err;
      }
    },
    async check(_shot, picture) {
      await backgroundTurn(); // not while the camera's timing a flash
      const verdict = await within(120_000, checkFile(new Blob([picture], { type: "image/jpeg" })));
      if (verdict !== "ok") throw new Refused("Mesh doesn't allow nudity or sexual images.");
    },
    upload: (_shot, photo, thumb) => uploadRollShot(photo, thumb),
    file,
    discard: (shot) => { removeShotFiles(shot).catch(() => {}); },
  },
});

/**
 * Takes a shot: `frame` is a JPEG (bytes) of what the camera saw. Resolves
 * once it's safely kept, and it saves by itself from there: to true, or to
 * false if this phone will only keep it until Mesh is closed.
 */
export function takeShot(roll, frame, { flash, mirrored }) {
  return saver.add({
    id: doc(photosOf(roll.id)).id,
    uid: me(), rollId: roll.id, takenAt: Date.now(),
    flash, mirrored, mono: roll.film === "mono", stage: "taken",
  }, frame);
}

/** Saves shots in the background, any left from last time too, until the returned function is called. */
export function startSavingShots() {
  const wake = () => { if (document.visibilityState === "visible") saver.wake().catch(() => {}); };
  wake();
  window.addEventListener("online", wake);
  window.addEventListener("pageshow", wake);
  document.addEventListener("visibilitychange", wake);
  return () => {
    window.removeEventListener("online", wake);
    window.removeEventListener("pageshow", wake);
    document.removeEventListener("visibilitychange", wake);
  };
}

/** Tries your unsaved shots again now. */
export const retryShots = () => saver.wake();

/** `listener(err, shot)` when a shot can't be saved; the error's message says why. */
export function onShotRefused(listener) {
  refusalListeners.add(listener);
  return () => { refusalListeners.delete(listener); };
}

/** Your shots that aren't saved yet (see Saving in lib/shots/saver.ts), and a listener for when that changes. */
export const unsavedShots = saver.state;
export const onUnsavedShots = saver.subscribe;

/** Gives up on unsaved shots that match. */
export const forgetShots = (match) => saver.forget(match);

const MONTH = 30 * 86_400_000;
const usedKey = (rollId) => `shots:${me()}:${rollId}`;

/** Someone starting or joining a roll has used none of theirs, so they can shoot without waiting to be told so. */
export function noneUsedYet(rollId) {
  if (readSnapshot(usedKey(rollId), MONTH) === null) saveSnapshot(usedKey(rollId), 0);
}

/**
 * How many of your 27 you've used on a roll, counting every shot on this
 * phone that's still to be saved, as it changes: `listener(used)`. It starts
 * with what it was last time, so there's no waiting for signal to shoot.
 */
export function listenMyShots(rollId, listener, onError) {
  const kept = usedKey(rollId);
  let count = readSnapshot(kept, MONTH);
  let certain = false;
  const report = () => {
    if (count === null) return;
    // Firestore's number has any write on its way in it already.
    const unsaved = saver.state().shots.filter((s) => s.rollId === rollId && !(certain && onTheWay.has(s.id))).length;
    listener(Math.min(SHOTS_PER_PERSON, count + unsaved));
  };
  const stopSaver = saver.subscribe(report);
  const stopCount = onSnapshot(doc(db, "rolls", rollId, "shots", me()), { includeMetadataChanges: true }, (snap) => {
    // Until the server has answered, Firestore's number is a guess.
    if (!certain && snap.metadata.fromCache) return;
    certain = true;
    count = snap.data()?.count || 0;
    if (!snap.metadata.hasPendingWrites) saveSnapshot(kept, count);
    report();
  }, onError);
  report();
  return () => { stopSaver(); stopCount(); };
}
