// Your rolls as they were last time, kept on this device (lib/snapshot.ts)
// so they open straight away, with or without signal, and refresh after.
import { fetchMyRolls, me, sortRolls } from "@/data";
import { readSnapshot, saveSnapshot } from "@/lib/snapshot";

const KEPT_MS = 30 * 86_400_000;
const name = () => `rolls:${me()}`;

/** Your rolls last time, or null. */
export function rememberedRolls() {
  const rolls = me() && readSnapshot(name(), KEPT_MS);
  return rolls ? sortRolls(rolls) : null;
}

/** One of them, or undefined. */
export const rememberedRoll = (id) => rememberedRolls()?.find((r) => r.id === id);

/** Fetches your rolls (see fetchMyRolls), remembering them for next time. */
export async function refreshMyRolls() {
  const rolls = await fetchMyRolls();
  saveSnapshot(name(), rolls);
  return rolls;
}

/** Remembers how one of your rolls is now. */
export function rememberRoll(roll) {
  const rest = (rememberedRolls() || []).filter((r) => r.id !== roll.id);
  saveSnapshot(name(), roll.members?.includes(me()) ? [...rest, roll] : rest);
}

/** Forgets one that's gone. */
export const forgetRoll = (id) => saveSnapshot(name(), (rememberedRolls() || []).filter((r) => r.id !== id));
