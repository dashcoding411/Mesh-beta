import { useEffect } from "react";
import { onShotRefused, startSavingShots } from "@/data";
import { useToast } from "@/components/ui/toast-context";

/** Saves your roll shots in the background while you're signed in, and says if any can't be. */
export function useSavingShots(signedIn) {
  const toast = useToast();
  useEffect(() => (signedIn ? startSavingShots() : undefined), [signedIn]);
  useEffect(() => {
    let refused = [];
    let timer;
    const tell = () => {
      const why = [...new Set(refused)];
      toast({
        tone: "error",
        title: refused.length === 1 ? "A roll photo couldn't be saved" : `${refused.length} roll photos couldn't be saved`,
        body: why.length === 1 ? why[0] : undefined,
      });
      refused = [];
    };
    // Several at once (their roll was deleted, say) are told as one.
    const stop = onShotRefused((err) => {
      refused.push(err.message);
      clearTimeout(timer);
      timer = setTimeout(tell, 800);
    });
    return () => { stop(); clearTimeout(timer); };
  }, [toast]);
}
