// Rolls: a shared disposable camera. Everyone in a roll gets 27 shots, and
// nobody sees any photo (their own included) until it develops, at 9am by
// default. The rules hold the line: photos are unreadable before developAt,
// and each shot is tied to the shooter's count so 27 means 27.
import {
  collection, disableNetwork, doc, enableNetwork, getDoc, getDocsFromServer, limit, orderBy, query, serverTimestamp,
  Timestamp, where,
} from "firebase/firestore";
import { db } from "@/firebase";
import { me, snapToList, tsMillis } from "./core.js";
import { myProfile } from "./users.js";
import { forgetShots, noneUsedYet, removeShotFiles, SHOTS_PER_PERSON } from "./rollShots.js";
import { dataUrlBlob, fetchInline, isInline } from "@/lib/media";
import { forget, pushRollDeveloped, remind } from "@/lib/push.js";
import { siteOrigin } from "@/lib/native.js";
import { arrayRemove, arrayUnion, deleteDoc, setDoc, updateDoc } from "@/lib/saves";
import { within } from "@/lib/within";

export const MAX_MEMBERS = 50;
export const DEVELOP_HOUR = 9;
const HOUR = 3600000;
const DAY = 24 * HOUR;

const rollRef = (id) => doc(db, "rolls", id);

// With no connection Firestore waits for one rather than failing, so each
// thing here gets this long before whoever asked for it is told. (And lists
// come from the server: with no connection, the rest would look like none.)
const soon = (work) => within(15_000, work);

/** The next 9am at least `gapHours` after `fromMs`, in the device's time zone. */
export function nextDevelopAt(fromMs = Date.now(), gapHours = 4) {
  const earliest = fromMs + gapHours * HOUR;
  const d = new Date(earliest);
  d.setHours(DEVELOP_HOUR, 0, 0, 0);
  if (d.getTime() < earliest) d.setDate(d.getDate() + 1);
  return d.getTime();
}

/** Choices for when a roll develops: the next morning, the two after, and a week on. */
export function developChoices(fromMs = Date.now()) {
  const first = nextDevelopAt(fromMs);
  const at = (days) => { const d = new Date(first); d.setDate(d.getDate() + days); return d.getTime(); };
  return [first, at(1), at(2), at(6)];
}

/** "tomorrow at 9am", "today at 9am", "Saturday at 9am", "Sat 17 Oct at 9am". */
export function developLabel(ms, now = Date.now()) {
  const d = new Date(ms);
  // "9am", "8:30pm": the way Australians write times.
  const h = d.getHours();
  const hour = `${h % 12 || 12}${d.getMinutes() ? `:${String(d.getMinutes()).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
  const day = (offset) => { const x = new Date(now); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() + offset); return x.getTime(); };
  const start = new Date(ms).setHours(0, 0, 0, 0);
  if (start === day(0)) return `today at ${hour}`;
  if (start === day(1)) return `tomorrow at ${hour}`;
  if (start < day(7)) return `${d.toLocaleDateString(undefined, { weekday: "long" })} at ${hour}`;
  return `${d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} at ${hour}`;
}

/** "9h 12m", "42m", "under a minute". */
export function countdownLabel(ms, now = Date.now()) {
  const left = ms - now;
  if (left <= 60000) return "under a minute";
  const h = Math.floor(left / HOUR);
  const m = Math.floor((left % HOUR) / 60000);
  if (h >= 48) return `${Math.round(left / DAY)} days`;
  return h ? `${h}h ${m}m` : `${m}m`;
}

export const isDeveloped = (roll, now = Date.now()) => !!roll && tsMillis(roll.developAt) <= now;
export const isMember = (roll, uid = me()) => !!roll && !!uid && (roll.members || []).includes(uid);
export const rollUrl = (id) => `${siteOrigin()}/rolls/${encodeURIComponent(id)}`;

const MESH_HOSTS = ["joinmesh.social", "www.joinmesh.social", "mesh-a293c.web.app", "mesh-a293c.firebaseapp.com"];
/**
 * The roll in a pasted invite: a Mesh /rolls/… link, on its own or inside a
 * message ("join my roll https://…"). Null for anything else.
 */
export function rollIdFromLink(text, origin = window.location.origin) {
  const s = String(text || "").trim();
  const link = s.match(/https?:\/\/\S+/)?.[0] || s;
  let url;
  try { url = new URL(link, origin); } catch { return null; }
  if (!MESH_HOSTS.includes(url.hostname) && url.host !== new URL(origin).host) return null;
  return url.pathname.match(/^\/rolls\/([A-Za-z0-9_-]{6,64})\/?$/)?.[1] || null;
}

// A roll that's being started: trying again on a bad connection waits for
// the same one, rather than starting a second.
let starting = null;

/** `film` is "colour" or "mono" (black and white), for every photo on the roll. */
export async function createRoll({ title, developAt, gatheringId = "", film = "colour" }) {
  const key = JSON.stringify([me(), title, developAt, gatheringId, film]);
  if (starting?.key !== key) {
    const profile = await soon(myProfile());
    if (!profile?.username) throw new Error("Your profile hasn't loaded yet.");
    const ref_ = doc(collection(db, "rolls"));
    const roll = {
      title: title.trim().slice(0, 60),
      ownerId: me(),
      ownerName: profile.username,
      gatheringId: gatheringId || "",
      film: film === "mono" ? "mono" : "colour",
      members: [me()],
      open: true,
      photoCount: 0,
      developAt: Timestamp.fromMillis(developAt),
      createdAt: serverTimestamp(),
    };
    const mine = { key, roll: { id: ref_.id, ...roll, createdAt: Timestamp.now() }, saved: setDoc(ref_, roll) };
    const done = () => { if (starting === mine) starting = null; };
    mine.saved.then(done, done);
    starting = mine;
  }
  const { roll, saved } = starting;
  await soon(saved);
  noneUsedYet(roll.id);
  remind("roll", roll.id).catch(() => {});
  return roll;
}

/** A roll, or null if there isn't one. */
export async function fetchRoll(id) {
  const snap = await soon(getDoc(rollRef(id)));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/** Rolls you're in, developing soonest first, then the most recently developed. */
export async function fetchMyRolls() {
  if (!me()) return [];
  return sortRolls(snapToList(await soon(getDocsFromServer(query(collection(db, "rolls"), where("members", "array-contains", me()), limit(100))))));
}

/** Developing soonest first, then the most recently developed. */
export function sortRolls(list, now = Date.now()) {
  const live = list.filter((r) => !isDeveloped(r, now)).sort((a, b) => tsMillis(a.developAt) - tsMillis(b.developAt));
  const done = list.filter((r) => isDeveloped(r, now)).sort((a, b) => tsMillis(b.developAt) - tsMillis(a.developAt));
  return [...live, ...done];
}

export async function joinRoll(roll) {
  noneUsedYet(roll.id);
  await soon(updateDoc(rollRef(roll.id), { members: arrayUnion(me()) }));
  remind("roll", roll.id).catch(() => {});
}

/** Shots of yours that haven't saved yet go too. */
export async function leaveRoll(roll) {
  await soon(updateDoc(rollRef(roll.id), { members: arrayRemove(me()) }));
  forgetShots((shot) => shot.rollId === roll.id).catch(() => {});
  forget("roll", roll.id);
}

/** Owner only. Their photos stay unless the owner deletes them. */
export async function removeFromRoll(roll, uid) {
  await soon(updateDoc(rollRef(roll.id), { members: arrayRemove(uid) }));
}

export async function updateRoll(roll, fields) {
  const allowed = {};
  if ("title" in fields) allowed.title = fields.title.trim().slice(0, 60);
  if ("open" in fields) allowed.open = !!fields.open;
  await soon(updateDoc(rollRef(roll.id), allowed));
}

async function developNow(roll) {
  try {
    await soon(updateDoc(rollRef(roll.id), { developAt: serverTimestamp() }));
  } catch (err) {
    // A roll only develops once: if Firestore sent this twice (lib/saves.ts),
    // its time has been moved already.
    const latest = err?.code === "permission-denied" ? await fetchRoll(roll.id) : null;
    if (!latest || tsMillis(latest.developAt) >= tsMillis(roll.developAt)) throw err;
  }
}

/** Whoever started it (or Mesh staff, for testing): shooting ends and everyone sees every photo now. */
export async function developRollNow(roll) {
  await developNow(roll);
  // Everyone's "developed" notification goes out now rather than at the old time.
  pushRollDeveloped(roll.id);
}

/**
 * Reads a roll's photos, perhaps the moment it develops, when Firestore can
 * go on refusing them: to a connection made before then, or because this
 * phone's clock is a little ahead. So it asks again on a new connection, at
 * once and then a few seconds later.
 */
async function readPhotos(q) {
  const read = () => within(30_000, getDocsFromServer(q));
  for (const pause of [0, 3000]) {
    try { return await read(); } catch (err) { if (err?.code !== "permission-denied") throw err; }
    await new Promise((resolve) => setTimeout(resolve, pause));
    await disableNetwork(db);
    await enableNetwork(db);
  }
  return read();
}

/** Owner only: the photos (theirs and everyone's), then the roll. */
export async function deleteRoll(roll) {
  // Nobody can read a roll's photos until it develops, its owner included.
  // So one deleted while it's still shooting develops first: otherwise
  // everyone's photos would be left behind with no roll to find them by.
  if (!isDeveloped(roll)) await developNow(roll);
  const photos = (await readPhotos(query(collection(db, "rolls", roll.id, "photos"), limit(2000)))).docs;
  const counts = (await soon(getDocsFromServer(query(collection(db, "rolls", roll.id, "shots"), limit(100))))).docs;
  // All at once: a full roll one after another would take minutes.
  await within(120_000, Promise.all([...photos, ...counts].map((d) => deleteDoc(d.ref))));
  await forgetShots((shot) => shot.rollId === roll.id).catch(() => {});
  await soon(deleteDoc(rollRef(roll.id)));
  for (const d of photos) if (d.data().authorId === me()) removeShotFiles(d.data()).catch(() => {});
  forget("roll", roll.id);
  // Everyone else's "it has developed" reminder goes too (the push Worker
  // drops them once it sees the roll is gone).
  pushRollDeveloped(roll.id);
}

/** Your own photos in a roll, for downloading your data and deleting your account. */
export async function fetchMyRollPhotos(rollId) {
  return snapToList(await getDocsFromServer(query(collection(db, "rolls", rollId, "photos"), where("authorId", "==", me()), limit(SHOTS_PER_PERSON))));
}

/** A roll photo as a File, to post, save or share. */
export async function rollPhotoFile(photo, name = `roll-${photo.id}.jpg`) {
  if (isInline(photo.url)) {
    // Stored in the database: decoded, not fetched (see dataUrlBlob).
    const blob = dataUrlBlob(await fetchInline(photo.url));
    if (!blob) throw new Error("That photo isn't there any more.");
    const ext = { "image/webp": "webp", "image/png": "png" }[blob.type];
    return new File([blob], ext ? name.replace(/\.jpg$/, `.${ext}`) : name, { type: blob.type || "image/jpeg" });
  }
  const res = await fetch(photo.url);
  // Without this, an error page would be saved as if it were the photo.
  if (!res.ok) throw new Error(`That photo couldn't be fetched (${res.status}).`);
  return new File([await res.blob()], name, { type: "image/jpeg" });
}

/** Files for the picked photos (ids, in the order picked). */
export const pickedRollFiles = (photos, picked) =>
  Promise.all(picked.map((id) => rollPhotoFile(photos.find((p) => p.id === id))));

/** When a roll photo was taken, in ms. Older ones only say when they were saved. */
export const shotAt = (photo) => tsMillis(photo.takenAt || photo.createdAt);

/** Every photo, in the order they were taken. Only after it develops (the rules). */
export async function fetchRollPhotos(rollId) {
  const q = query(collection(db, "rolls", rollId, "photos"), orderBy("createdAt", "asc"), limit(MAX_MEMBERS * SHOTS_PER_PERSON));
  return snapToList(await readPhotos(q)).sort((a, b) => shotAt(a) - shotAt(b));
}

/** The photo's author, or the roll's owner. The image goes when its author removes it. */
export async function deleteRollPhoto(roll, photo) {
  await soon(deleteDoc(doc(db, "rolls", roll.id, "photos", photo.id)));
  if (photo.authorId === me()) removeShotFiles(photo).catch(() => {});
}

// Seen developed rolls, so "your roll developed" shows once per device.
const seenKey = (id) => `mesh:roll-seen:${id}`;
export function rollSeen(id) { try { return !!localStorage.getItem(seenKey(id)); } catch { return true; } }
export function markRollSeen(id) { try { localStorage.setItem(seenKey(id), "1"); } catch { /* storage blocked */ } }

// The develop time in a calendar, so a phone reminds you at 9am.

const icsTime = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/[,;]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n");

export function rollIcs(roll) {
  const at = tsMillis(roll.developAt);
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Mesh//Rolls//EN", "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:roll-${roll.id}@mesh`,
    `DTSTAMP:${icsTime(Date.now())}`,
    `DTSTART:${icsTime(at)}`,
    `DTEND:${icsTime(at + 15 * 60000)}`,
    `SUMMARY:${icsText(`Your roll develops: ${roll.title}`)}`,
    `DESCRIPTION:${icsText(rollUrl(roll.id))}`,
    `URL:${rollUrl(roll.id)}`,
    "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(`${roll.title} has developed`)}`, "TRIGGER:PT0M", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
}

export function rollGoogleCalendarUrl(roll) {
  const at = tsMillis(roll.developAt);
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: "TEMPLATE",
    text: `Your roll develops: ${roll.title}`,
    dates: `${icsTime(at)}/${icsTime(at + 15 * 60000)}`,
    details: rollUrl(roll.id),
  })}`;
}

// Gatherings: the host can start one roll for a gathering.
export async function startGatheringRoll(event) {
  const roll = await createRoll({
    title: event.title,
    developAt: nextDevelopAt(Math.max(Date.now(), tsMillis(event.startsAt))),
    gatheringId: event.id,
  });
  await soon(updateDoc(doc(db, "events", event.id), { rollId: roll.id }));
  return roll;
}
