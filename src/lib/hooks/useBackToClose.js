import { useEffect, useRef } from "react";

let last = 0;

/**
 * For something that fills the screen: while it's open, going Back (the
 * phone's button, or a swipe) closes it rather than leaving the page it's over.
 */
export function useBackToClose(onClose) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const id = ++last;
    const open = () => window.history.state?.over === id;
    const { state } = window.history;
    window.history.pushState({ ...state, depth: (state?.depth || 0) + 1, over: id }, "");
    const onPop = () => { if (!open()) close.current(); };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      // Closed some other way: take the step back it would have taken. A
      // moment later, as in development React runs effects twice.
      setTimeout(() => { if (open()) window.history.back(); });
    };
  }, []);
}
