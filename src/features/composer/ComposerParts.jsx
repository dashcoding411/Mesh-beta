import { lazy, Suspense, useEffect } from "react";
import { createPortal } from "react-dom";
import { Globe, Lock } from "lucide-react";

import { useFocusTrap } from "@/lib/hooks/useFocusTrap";

export const PhotoEditor = lazy(() => import("@/components/PhotoEditor"));

// The photo editor (text, turning, brightness, contrast, saturation) over
// everything, for one photo in the post.
export function EditorLayer({ file, onClose, onDone }) {
  const trap = useFocusTrap();
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return createPortal(
    <div ref={trap} role="dialog" aria-modal="true" aria-label="Edit photo" className="fixed inset-0 z-[60] bg-black">
      <Suspense fallback={null}>
        <PhotoEditor file={file} backLabel="Cancel" actions={[{ id: "done", label: "Done", primary: true }]}
          onBack={onClose} onDone={(_, f) => onDone(f)} />
      </Suspense>
    </div>,
    document.body,
  );
}

export function Visibility({ value, onChange, locked }) {
  const opts = [
    { id: "public", label: "Everyone", icon: Globe },
    { id: "followers", label: "Followers", icon: Lock },
  ];
  return (
    <div role="radiogroup" aria-label="Who can see this" className="inline-flex rounded-control bg-surface-2 p-1">
      {opts.map((o) => {
        const on = value === o.id;
        const Icon = o.icon;
        return (
          <button key={o.id} type="button" role="radio" aria-checked={on} disabled={locked && o.id === "public"}
            onClick={() => onChange(o.id)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                e.preventDefault();
                if (!locked) onChange(o.id === "public" ? "followers" : "public");
              }
            }}
            tabIndex={on ? 0 : -1}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-[9px] px-3 text-caption font-semibold transition-colors disabled:opacity-40 ${
              on ? "bg-surface-3 text-fg shadow-raised" : "text-fg-subtle hover:text-fg-muted"
            }`}>
            <Icon size={14} aria-hidden="true" /> {o.label}
          </button>
        );
      })}
    </div>
  );
}

// A way to add media, in the empty media area.
export function SourceTile({ id, icon: Icon, label, onClick, primary = false, describedBy }) {
  return (
    <button id={id} type="button" onClick={onClick} aria-describedby={describedBy}
      className={`press flex min-h-24 flex-col items-center justify-center gap-2 rounded-control px-2 py-4 text-callout font-semibold ${
        primary ? "bg-accent text-white" : "bg-surface-2 text-fg hover:bg-surface-3"
      }`}>
      <Icon size={24} aria-hidden="true" />
      {label}
    </button>
  );
}
