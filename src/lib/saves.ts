// Saving to Firestore. Everything that saves uses these, not Firebase's own,
// which can say a save was refused when it worked.
//
// When its connection restarts (signal comes back, the phone wakes up, a
// sign-in is renewed), Firestore sends every save it's had no answer to again.
// If the first copy had arrived, the second is usually against the rules: a
// roll, a photo or a profile can only be made once. Mesh would say it couldn't
// be saved, so people would try again and end up with two, or be told their
// handle had been taken, by themselves. So a refused save is looked for before
// anyone's told it failed.
import {
  arrayRemove as firebaseArrayRemove, arrayUnion as firebaseArrayUnion, deleteDoc as firebaseDelete, doc, FieldValue,
  getDocFromServer, setDoc as firebaseSet, Timestamp, updateDoc as firebaseUpdate, writeBatch as firebaseBatch,
  type CollectionReference, type DocumentData, type DocumentReference, type Firestore, type SetOptions, type UpdateData,
  type WriteBatch,
} from "firebase/firestore";

type Fields = Record<string, unknown>;
type Updates = UpdateData<DocumentData>;

/** What a save does to a document: sets it, updates some of its fields or, with neither, deletes it. */
interface Change {
  ref: DocumentReference;
  sets?: Fields;
  updates?: Updates;
}

// ---- Looking for a save ----

/** Yes, no, or can't tell. */
type Answer = boolean | undefined;

/** Yes if something says so and nothing says otherwise. */
function agreed(answers: Answer[]): Answer {
  if (answers.includes(false)) return false;
  return answers.includes(true) ? true : undefined;
}

/** What's in each arrayUnion and arrayRemove, which Firebase doesn't say. */
const lists = new WeakMap<FieldValue, { added: boolean; items: unknown[] }>();

/** Whether a field we sent (`ours`) is what the server has. */
function matches(ours: unknown, theirs: unknown): Answer {
  if (ours instanceof FieldValue) {
    const list = lists.get(ours);
    if (!list) return undefined; // the server's clock, or adding to a number
    const has = (item: unknown) => Array.isArray(theirs) && theirs.some((x) => matches(item, x) === true);
    return list.added ? list.items.every(has) : !list.items.some(has);
  }
  if (ours instanceof Date) return theirs instanceof Timestamp && theirs.toMillis() === ours.getTime();
  if (Array.isArray(ours)) {
    return Array.isArray(theirs) && ours.length === theirs.length && ours.every((x, i) => matches(x, theirs[i]) !== false);
  }
  if (ours && typeof ours === "object") {
    // Firebase's own kinds: a time, a place, some bytes.
    if ("isEqual" in ours) return !!theirs && (ours as { isEqual(x: unknown): boolean }).isEqual(theirs);
    return agreed(Object.entries(ours).map(([key, value]) => matches(value, (theirs as Fields | null | undefined)?.[key])));
  }
  return ours === theirs;
}

async function isThere({ ref, sets, updates }: Change): Promise<Answer> {
  const snap = await getDocFromServer(ref).catch(() => null);
  // Either it isn't ours to read, or it's still changing on this device.
  if (!snap || snap.metadata.hasPendingWrites) return undefined;
  if (!sets && !updates) return !snap.exists();
  if (!snap.exists()) return false;
  if (sets) return matches(sets, snap.data());
  return agreed(Object.entries(updates || {}).map(([path, value]) => matches(value, snap.get(path))));
}

/** Whether the server has all these changes already. Not being able to tell counts as no. */
async function arrived(changes: Change[]): Promise<boolean> {
  // They're saved all together or not at all, so the first few speak for the rest.
  return Promise.all(changes.slice(0, 10).map(isThere)).then((answers) => agreed(answers) === true, () => false);
}

// ---- Saving ----

let onTheirWay = 0;
const waiting = new Set<() => void>();

/** Runs `task` once nothing's being saved, or after `limit` ms if something still is. */
export function afterSaves(task: () => void, limit = 5000): void {
  if (!onTheirWay) {
    task();
    return;
  }
  const run = () => {
    clearTimeout(timer);
    waiting.delete(run);
    task();
  };
  const timer = setTimeout(run, limit);
  waiting.add(run);
}

async function save(changes: Change[], send: () => Promise<void>): Promise<void> {
  onTheirWay += 1;
  try {
    await send();
  } catch (err) {
    const refused = ["permission-denied", "already-exists"].includes((err as { code?: string })?.code || "");
    if (!refused || !(await arrived(changes))) throw err;
  } finally {
    onTheirWay -= 1;
    if (!onTheirWay) [...waiting].forEach((run) => run());
  }
}

export function setDoc(ref: DocumentReference, data: Fields, options: SetOptions = {}): Promise<void> {
  return save([{ ref, sets: data }], () => firebaseSet(ref, data, options));
}

export async function addDoc(list: CollectionReference, data: Fields): Promise<DocumentReference> {
  const ref = doc(list);
  await setDoc(ref, data);
  return ref;
}

export function updateDoc(ref: DocumentReference, data: Updates): Promise<void> {
  return save([{ ref, updates: data }], () => firebaseUpdate(ref, data));
}

export function deleteDoc(ref: DocumentReference): Promise<void> {
  return save([{ ref }], () => firebaseDelete(ref));
}

/** Several changes, saved all together or not at all. */
export function writeBatch(db: Firestore): Pick<WriteBatch, "set" | "update" | "delete" | "commit"> {
  const batch = firebaseBatch(db);
  const changes: Change[] = [];
  const mine = {
    set(ref: DocumentReference, data: Fields, options: SetOptions = {}) {
      batch.set(ref, data, options);
      changes.push({ ref, sets: data });
      return mine;
    },
    update(ref: DocumentReference, data: Updates) {
      batch.update(ref, data);
      changes.push({ ref, updates: data });
      return mine;
    },
    delete(ref: DocumentReference) {
      batch.delete(ref);
      changes.push({ ref });
      return mine;
    },
    commit: () => save(changes, () => batch.commit()),
  };
  return mine as unknown as WriteBatch;
}

export function arrayUnion(...items: unknown[]): FieldValue {
  const value = firebaseArrayUnion(...items);
  lists.set(value, { added: true, items });
  return value;
}

export function arrayRemove(...items: unknown[]): FieldValue {
  const value = firebaseArrayRemove(...items);
  lists.set(value, { added: false, items });
  return value;
}
