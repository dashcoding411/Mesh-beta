// Where a roll's shots wait on this phone until they're saved. A shot is
// written here as it's taken, before the camera says TAKEN, so locking the
// phone, losing signal, closing Mesh or a crash can't lose it.
//
// Storage on phones can't always be relied on (on iPhones, a home-screen
// app's IndexedDB can stop answering once the app has been left and
// reopened), so there are several places to keep a shot, tried in order. One
// that doesn't answer is left alone for a couple of minutes.
import { SlowError, within } from "@/lib/within";

/** How far along saving a shot is. */
export type Stage = "taken" | "developed" | "uploaded";
const STAGES: Stage[] = ["taken", "developed", "uploaded"];

/** A shot that isn't saved yet. Its pictures are kept beside it, and read one at a time. */
export interface Shot {
  /** The photo's id in the roll, chosen as it's taken: saving it twice still makes one photo. */
  id: string;
  /** Whose it is. */
  uid: string;
  rollId: string;
  /** When it was taken, in ms. */
  takenAt: number;
  /** Lit as a flash would, or "real" if the phone's own flash was on it. */
  flash: boolean | "real";
  mirrored: boolean;
  /** Black and white film. */
  mono: boolean;
  stage: Stage;
  // Once developed:
  width?: number;
  height?: number;
  // Once uploaded:
  url?: string;
  thumb?: string;
}

/** What's kept of a shot: the camera's frame, then the developed photo and its small copy. */
export type Part = "frame" | "photo" | "thumb";
export type Parts = Partial<Record<Part, ArrayBuffer>>;
const PARTS: Part[] = ["frame", "photo", "thumb"];

/** Somewhere shots can be kept. */
export interface Place {
  /** Whether what's here is still here after Mesh is closed. */
  lasting: boolean;
  /** Keeps a shot and its pictures, in place of whatever was kept for it before. */
  put(shot: Shot, parts: Parts): Promise<void>;
  list(): Promise<Shot[]>;
  read(id: string, part: Part): Promise<ArrayBuffer | null>;
  remove(id: string): Promise<void>;
}

export type Vault = ReturnType<typeof createVault>;

// Ids of shots saved or given up on lately, so a place that couldn't let go
// of its copy at the time can't bring one back.
const GONE_KEY = "mesh:shots-gone";
const readGone = (): string[] => {
  try { return JSON.parse(localStorage.getItem(GONE_KEY) || "[]"); } catch { return []; }
};
const writeGone = (ids: string[]) => {
  try { localStorage.setItem(GONE_KEY, JSON.stringify(ids.slice(-100))); } catch { /* storage blocked */ }
};

/**
 * `places` in the order to try them. `patience` is how long one has to
 * answer, and `rest` how long one that didn't is left alone. Someone's
 * waiting on the camera while a shot's being kept, so after `hurry` the next
 * place is asked as well.
 */
export function createVault(places: Place[], { patience = 3000, rest = 120_000, hurry = 400 } = {}) {
  const resting = new Map<Place, number>();
  const gone = new Set(readGone());

  function ask<T>(place: Place, work: () => Promise<T>): Promise<T> {
    if (Date.now() < (resting.get(place) ?? 0)) return Promise.reject(new SlowError());
    return within(patience, work()).catch((err: unknown) => {
      if (err instanceof SlowError) resting.set(place, Date.now() + rest);
      throw err;
    });
  }
  const quietly = (work: Promise<unknown>) => { work.catch(() => {}); };

  return {
    /** Keeps a shot. Resolves to whether it would survive Mesh being closed. */
    keep(shot: Shot, parts: Parts): Promise<boolean> {
      return new Promise((resolve, reject) => {
        const left = [...places];
        let trying = 0;
        let kept = false;
        const tryNext = () => {
          const place = left.shift();
          if (!place) return reject(new Error("There's nowhere on this device to keep that photo."));
          trying += 1;
          // (Not one that wouldn't last, though, while one that would may yet answer.)
          const slow = setTimeout(() => { if (left[0]?.lasting) tryNext(); }, hurry);
          ask(place, () => place.put(shot, parts)).finally(() => clearTimeout(slow)).then(() => {
            kept = true;
            resolve(place.lasting);
          }, () => {
            trying -= 1;
            if (!kept && (!trying || left[0]?.lasting)) tryNext();
          });
        };
        tryNext();
      });
    },

    /**
     * Every shot still here, oldest first. `all` is false if a place didn't
     * answer, so there may be more.
     */
    async list(): Promise<{ shots: Shot[]; all: boolean }> {
      const best = new Map<string, Shot>();
      let all = true;
      for (const place of places) {
        let shots: Shot[] = [];
        try { shots = await ask(place, () => place.list()); } catch { all = false; }
        for (const shot of shots) {
          if (gone.has(shot.id)) {
            quietly(ask(place, () => place.remove(shot.id)));
            continue;
          }
          const known = best.get(shot.id);
          if (!known || STAGES.indexOf(shot.stage) > STAGES.indexOf(known.stage)) best.set(shot.id, shot);
        }
      }
      return { shots: [...best.values()].sort((a, b) => a.takenAt - b.takenAt), all };
    },

    /** One of a shot's pictures, or null if it isn't kept any more. Fails if a place that may have it doesn't answer. */
    async read(id: string, part: Part): Promise<ArrayBuffer | null> {
      let problem: unknown = null;
      for (const place of places) {
        try {
          const bytes = await ask(place, () => place.read(id, part));
          if (bytes) return bytes;
        } catch (err) {
          problem = err;
        }
      }
      if (problem) throw problem;
      return null;
    },

    /** Lets a shot go, wherever it's kept. */
    async drop(id: string): Promise<void> {
      gone.add(id);
      writeGone([...gone]);
      await Promise.allSettled(places.map((place) => ask(place, () => place.remove(id))));
    },
  };
}

const NAME = "mesh-shots";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("shots", { keyPath: "id" });
      req.result.createObjectStore("parts"); // by [shot id, part]
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Opened for each use: an iPhone can cut a connection left open.
async function inDatabase<T>(mode: IDBTransactionMode, work: (shots: IDBObjectStore, parts: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      // "strict": done means written to the phone's storage, not just on its way there.
      const tx = db.transaction(["shots", "parts"], mode, { durability: "strict" });
      const req = work(tx.objectStore("shots"), tx.objectStore("parts"));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error ?? new Error("The photo couldn't be kept."));
    });
  } finally {
    db.close();
  }
}

const partsOf = (id: string) => IDBKeyRange.bound([id], [id, []]);

const inIndexedDB: Place = {
  lasting: true,
  async put(shot, kept) {
    await inDatabase("readwrite", (shots, parts) => {
      parts.delete(partsOf(shot.id));
      for (const part of PARTS) {
        const bytes = kept[part];
        if (bytes) parts.put(bytes, [shot.id, part]);
      }
      return shots.put(shot);
    });
  },
  list: () => inDatabase<Shot[]>("readonly", (shots) => shots.getAll()),
  read: (id, part) => inDatabase<ArrayBuffer | undefined>("readonly", (_shots, parts) => parts.get([id, part])).then((b) => b ?? null),
  async remove(id) {
    await inDatabase("readwrite", (shots, parts) => {
      parts.delete(partsOf(id));
      return shots.delete(id);
    });
  },
};

// The browser's file cache, for when IndexedDB isn't there or isn't answering.
const pathOf = (id: string, part?: Part) => `/-/shots/${id}${part ? `/${part}` : ""}`;

const inFileCache: Place = {
  lasting: true,
  async put(shot, parts) {
    const cache = await caches.open(NAME);
    // The pictures before the shot, so one that's listed always has them.
    for (const part of PARTS) {
      const bytes = parts[part];
      if (bytes) await cache.put(pathOf(shot.id, part), new Response(bytes));
    }
    await cache.put(pathOf(shot.id), new Response(JSON.stringify(shot)));
    for (const part of PARTS) if (!parts[part]) await cache.delete(pathOf(shot.id, part));
  },
  async list() {
    const cache = await caches.open(NAME);
    const shots: Shot[] = [];
    for (const req of await cache.keys()) {
      if (!/^\/-\/shots\/[^/]+$/.test(new URL(req.url).pathname)) continue;
      const res = await cache.match(req);
      if (res) shots.push((await res.json()) as Shot);
    }
    return shots;
  },
  async read(id, part) {
    const res = await (await caches.open(NAME)).match(pathOf(id, part));
    return res ? res.arrayBuffer() : null;
  },
  async remove(id) {
    const cache = await caches.open(NAME);
    await cache.delete(pathOf(id));
    for (const part of PARTS) await cache.delete(pathOf(id, part));
  },
};

/** Only until Mesh is closed. The last resort. */
export function inMemory(): Place {
  const kept = new Map<string, { shot: Shot; parts: Parts }>();
  return {
    lasting: false,
    async put(shot, parts) { kept.set(shot.id, { shot, parts }); },
    async list() { return [...kept.values()].map((k) => k.shot); },
    async read(id, part) { return kept.get(id)?.parts[part]?.slice(0) ?? null; },
    async remove(id) { kept.delete(id); },
  };
}

/** The places this device has. */
export function placesHere(): Place[] {
  const places: Place[] = [];
  try { if (typeof indexedDB !== "undefined" && indexedDB) places.push(inIndexedDB); } catch { /* blocked */ }
  try { if (typeof caches !== "undefined" && caches) places.push(inFileCache); } catch { /* blocked */ }
  return [...places, inMemory()];
}
