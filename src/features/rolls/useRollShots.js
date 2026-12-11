import { useCallback, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { listenMyShots, onUnsavedShots, unsavedShots } from "@/data";

const SLOW_MS = 8000;

/**
 * How many of your 27 shots on a roll you've `used`: null until that's
 * known, with `slow` if it's taking too long, and `retry` to ask again.
 */
export function useShotsUsed(rollId) {
  const [used, setUsed] = useState(null);
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Before anything's drawn, as it's usually known already.
  useLayoutEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    const stop = listenMyShots(rollId, (n) => { clearTimeout(timer); setSlow(false); setUsed(n); }, () => setSlow(true));
    return () => { clearTimeout(timer); stop(); };
  }, [rollId, attempt]);
  const retry = useCallback(() => { setSlow(false); setAttempt((n) => n + 1); }, []);
  return { used, slow, retry };
}

/** How saving your shots on a roll is going: how many aren't saved yet, and see Saving in lib/shots/saver.ts. */
export function useUnsavedShots(rollId) {
  const { shots, waiting, problem, atRisk } = useSyncExternalStore(onUnsavedShots, unsavedShots);
  return { unsaved: shots.filter((s) => s.rollId === rollId).length, waiting, problem, atRisk };
}
