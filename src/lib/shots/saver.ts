// Saves a roll's shots in the background, from where they're kept on the
// phone (vault.ts): each is developed, checked, uploaded and added to its
// roll. Whatever goes wrong, the shot stays kept and is tried again, for as
// long as it takes, and one left over from last time carries on where it got
// to. A shot is only ever let go once it's in the roll, or never can be.
import { type Shot, type Vault } from "./vault";

/** A shot that can't be saved, however often it's tried. The message says why, for whoever took it. */
export class Refused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Refused";
  }
}

/** The shot isn't this tab's to save any more. */
class Gone extends Error {}

export interface Developed {
  photo: ArrayBuffer;
  /** A small copy, for the roll's grid. */
  thumb: ArrayBuffer;
  width: number;
  height: number;
}

/**
 * The work, which needs Mesh's servers (data/rollShots.js). Any step may
 * fail; only Refused is final. An error with `retryable: false` is unlikely
 * to go better next time, so it's left a while.
 */
export interface Steps {
  /** The account whose shots to save ("" for none). */
  who(): string;
  develop(shot: Shot, frame: ArrayBuffer): Promise<Developed>;
  /** Checks a developed picture is allowed on Mesh. */
  check(shot: Shot, picture: ArrayBuffer): Promise<void>;
  upload(shot: Shot, photo: ArrayBuffer, thumb: ArrayBuffer | null): Promise<{ url: string; thumb?: string }>;
  /** Adds it to its roll. */
  file(shot: Shot): Promise<void>;
  /** Removes what was uploaded for a shot that won't be saved after all. */
  discard(shot: Shot): void;
}

export interface Saving {
  /** Shots not saved yet, oldest first. */
  shots: Shot[];
  /** None of them can be saved right now: they're waiting to be tried again. */
  waiting: boolean;
  /** While they're waiting, what went wrong. */
  problem: unknown;
  /** Some would be lost if Mesh were closed (this phone wouldn't keep them). */
  atRisk: boolean;
}

interface Job {
  shot: Shot;
  busy: boolean;
  tries: number;
  /** When to try it next, in ms. */
  due: number;
  /** Whether it's kept somewhere that outlasts Mesh being closed. */
  lasting: boolean;
  /** Whether it's passed the image check. */
  checked: boolean;
  /** What went wrong last time it was tried. */
  problem: unknown;
}

const newJob = (shot: Shot, lasting: boolean): Job => ({ shot, busy: false, tries: 0, due: 0, lasting, checked: false, problem: null });

const WAITS = [2, 5, 10, 20, 30, 60, 60, 60, 120, 300].map((s) => s * 1000);
const A_WHILE = 10 * 60_000;
// A shot nobody has managed to save in a month isn't kept on their phone for ever.
const MONTH = 30 * 86_400_000;

export function createSaver({ vault, steps, onRefused = () => {}, waits = WAITS, lanes = 3 }: {
  vault: Vault;
  steps: Steps;
  onRefused?: (shot: Shot, err: Refused) => void;
  waits?: number[];
  /** How many shots are worked on at once. */
  lanes?: number;
}) {
  const jobs = new Map<string, Job>();
  const listeners = new Set<() => void>();
  let state: Saving = { shots: [], waiting: false, problem: null, atRisk: false };
  let busy = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let again: ReturnType<typeof setTimeout> | undefined;

  function report() {
    const all = [...jobs.values()].sort((a, b) => a.shot.takenAt - b.shot.takenAt);
    const waiting = all.length > 0 && all.every((job) => !job.busy && job.tries > 0);
    state = {
      shots: all.map((job) => job.shot),
      waiting,
      problem: waiting ? all[0].problem : null,
      atRisk: all.some((job) => !job.lasting),
    };
    listeners.forEach((l) => l());
  }

  // Starts whatever can be started, and comes back when the next one's due.
  function pump() {
    clearTimeout(timer);
    const now = Date.now();
    let next = Infinity;
    for (const job of jobs.values()) {
      if (job.busy) continue;
      if (job.due > now) next = Math.min(next, job.due);
      else if (busy < lanes) run(job);
    }
    if (next < Infinity) timer = setTimeout(pump, Math.max(50, next - now));
    report();
  }

  async function run(job: Job) {
    job.busy = true;
    busy += 1;
    const { id, uid } = job.shot;
    // Not any more if it's been forgotten, or someone else has signed in.
    const mine = () => jobs.get(id) === job && steps.who() === uid;
    const finished = () => {
      if (jobs.get(id) === job) jobs.delete(id);
      report();
    };
    try {
      await save(job, mine);
      finished();
      await vault.drop(id);
    } catch (err) {
      if (err instanceof Gone) {
        finished();
      } else if (err instanceof Refused) {
        finished();
        steps.discard(job.shot);
        onRefused(job.shot, err);
        await vault.drop(id);
      } else {
        const unlikely = (err as { retryable?: boolean } | null)?.retryable === false;
        job.due = Date.now() + (unlikely ? A_WHILE : waits[Math.min(job.tries, waits.length - 1)]);
        job.tries += 1;
        job.problem = err;
        console.warn("A shot hasn't saved yet. Mesh will try again.", err);
      }
    } finally {
      job.busy = false;
      busy -= 1;
      pump();
    }
  }

  // Developing and checking are heavy, so they're one shot at a time.
  let turn: Promise<unknown> = Promise.resolve();
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const mine = turn.then(work);
    turn = mine.catch(() => {});
    return mine;
  }

  async function save(job: Job, mine: () => boolean) {
    const check = () => { if (!mine()) throw new Gone(); };
    const read = async (part: "frame" | "photo") => {
      const bytes = await vault.read(job.shot.id, part);
      if (!bytes) throw new Gone(); // another tab has it further along, or saved
      return bytes;
    };
    const advance = async (done: Partial<Shot>, parts: Parameters<Vault["keep"]>[1]) => {
      job.shot = { ...job.shot, ...done };
      job.lasting = await vault.keep(job.shot, parts);
      check();
    };

    let made: Developed | null = null;
    if (job.shot.stage === "taken") {
      const frame = await read("frame");
      made = await inTurn(() => { check(); return steps.develop(job.shot, frame); });
      check();
      const { photo, thumb, width, height } = made;
      await advance({ stage: "developed", width, height }, { photo, thumb });
    }
    if (job.shot.stage === "developed") {
      const photo = made?.photo ?? await read("photo");
      const thumb = made?.thumb ?? await vault.read(job.shot.id, "thumb");
      if (!job.checked) {
        await inTurn(() => { check(); return steps.check(job.shot, thumb ?? photo); });
        job.checked = true;
      }
      check();
      const stored = await steps.upload(job.shot, photo, thumb);
      if (!mine()) {
        steps.discard({ ...job.shot, ...stored });
        throw new Gone();
      }
      await advance({ stage: "uploaded", ...stored }, {});
    }
    check();
    await steps.file(job.shot);
  }

  let looking: Promise<void> | null = null;
  async function look() {
    const who = steps.who();
    for (const [id, job] of jobs) {
      if (job.shot.uid === who) job.due = 0;
      else jobs.delete(id); // still kept, for when they're back
    }
    pump();
    if (!who) return;
    const { shots, all } = await vault.list();
    for (const shot of shots) {
      if (Date.now() - shot.takenAt > MONTH) vault.drop(shot.id);
      else if (shot.uid === who && !jobs.has(shot.id)) jobs.set(shot.id, newJob(shot, true));
    }
    pump();
    if (!all) {
      clearTimeout(again);
      again = setTimeout(wake, 60_000);
    }
  }
  /** Tries every unsaved shot now, including any left on this phone from before. */
  function wake(): Promise<void> {
    looking ||= look().finally(() => { looking = null; });
    return looking;
  }

  return {
    /**
     * Takes charge of a new shot. Resolves once it's safely kept: to true, or
     * to false if it's only kept until Mesh is closed.
     */
    async add(shot: Shot, frame: ArrayBuffer): Promise<boolean> {
      const lasting = await vault.keep(shot, { frame });
      jobs.set(shot.id, newJob(shot, lasting));
      pump();
      return lasting;
    },

    wake,

    /** Gives up on the unsaved shots that match, and removes them from this phone. */
    async forget(match: (shot: Shot) => boolean): Promise<void> {
      const ids = new Set<string>();
      for (const { shot } of jobs.values()) if (match(shot)) ids.add(shot.id);
      for (const id of ids) jobs.delete(id);
      report();
      for (const shot of (await vault.list()).shots) if (match(shot)) ids.add(shot.id);
      await Promise.all([...ids].map((id) => vault.drop(id)));
    },

    state: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
