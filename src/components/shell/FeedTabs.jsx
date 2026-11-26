import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { FEED_TABS } from "../../lib/surfaces";
import { navigate } from "../../lib/router";
import { scrollOrRefresh } from "./scrollOrRefresh";

// The feed (For you or Following) is a menu, like Instagram's, rather than
// side-by-side tabs. Interests narrow Search's Explore grid, not Home.
export default function FeedTabs({ mode, guest = false }) {
  if (guest) return null;
  const current = mode === "following" ? "following" : "foryou";
  const pick = (id) => (id === current ? scrollOrRefresh() : navigate(FEED_TABS.find((t) => t.id === id).path));
  return (
    <div data-tour="feed-tabs" className="flex items-center gap-2 px-4 py-2">
      <FeedPicker mode={mode} onPick={pick} />
    </div>
  );
}

function FeedPicker({ mode, onPick }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const current = FEED_TABS.find((t) => t.id === (mode === "following" ? "following" : "foryou"));

  useEffect(() => {
    if (!open) return undefined;
    wrap.current?.querySelector("[role=menuitemradio]")?.focus();
    const away = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false); };
    const key = (e) => { if (e.key === "Escape") { setOpen(false); wrap.current?.querySelector("button")?.focus(); } };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [open]);

  return (
    <div ref={wrap} className="relative shrink-0">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}
        className="press inline-flex min-h-9 items-center gap-1 rounded-full bg-fg px-3.5 font-display text-callout font-bold text-canvas">
        {current.label} <ChevronDown size={15} strokeWidth={2.5} aria-hidden="true" />
      </button>
      {open && (
        <div role="menu" aria-label="Feed" className="absolute left-0 top-full z-sheet mt-2 w-60 rounded-card border border-line bg-surface p-1.5 shadow-overlay anim-rise">
          {FEED_TABS.map((t) => (
            <button key={t.id} type="button" role="menuitemradio" aria-checked={t.id === current.id}
              onClick={() => { setOpen(false); onPick(t.id); }}
              className="flex min-h-12 w-full items-center gap-3 rounded-control px-3 text-left hover:bg-surface-2 focus:bg-surface-2">
              <span className="min-w-0 flex-1">
                <span className="block text-callout font-semibold text-fg">{t.label}</span>
                <span className="block text-caption text-fg-subtle">{t.id === "following" ? "Only people you follow, newest first" : "Everyone, newest first"}</span>
              </span>
              {t.id === current.id && <Check size={18} className="shrink-0 text-accent-text" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
