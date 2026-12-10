import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { newVersionReady } from "./reload";

// Detects a newer deployed build (on focus and every 10 minutes) and offers a reload.

const CHECK_MS = 10 * 60 * 1000;

export default function UpdateBanner() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let stop = false;
    const onShow = async () => {
      if (document.visibilityState === "visible" && await newVersionReady() && !stop) setReady(true);
    };
    const timer = setInterval(onShow, CHECK_MS);
    document.addEventListener("visibilitychange", onShow);
    return () => { stop = true; clearInterval(timer); document.removeEventListener("visibilitychange", onShow); };
  }, []);

  if (!ready) return null;
  return (
    <div role="status" className="flex shrink-0 items-center gap-2.5 border-b border-line bg-accent-soft px-4 py-2 pt-safe text-caption text-fg md:px-6 anim-fade">
      <RefreshCw size={16} className="shrink-0 text-accent-text" aria-hidden="true" />
      <span className="min-w-0 flex-1">There&apos;s a new version of Mesh.</span>
      <button type="button" onClick={() => window.location.reload()}
        className="press min-h-8 shrink-0 rounded-full bg-accent px-3 text-caption font-semibold text-white">Reload</button>
    </div>
  );
}
