import { Pencil } from "lucide-react";
import { Spinner } from "./States";

/**
 * Lies over a picture the viewer can change, like a circle's banner or photo
 * for its admin. Pointing at it (or tabbing to it) outlines the picture and
 * shows a pencil in the corner, so it's clear what a click will change. Touch
 * screens can't point, so there the pencil always shows. `rounded` matches
 * the picture's corners; `pencil` places the pencil.
 */
export default function EditHover({ label, onClick, busy = false, rounded = "", pencil = "right-2 top-2" }) {
  const reveal = busy ? "opacity-100" : "opacity-0 group-hover/edit:opacity-100 group-focus-visible/edit:opacity-100";
  return (
    <button type="button" onClick={onClick} disabled={busy} aria-label={label} title={label}
      className={`group/edit absolute inset-0 focus-visible:outline-none ${rounded}`}>
      <span aria-hidden="true"
        className={`pointer-events-none absolute inset-0 bg-black/15 ring-2 ring-inset ring-white transition-opacity ${rounded} ${reveal}`} />
      <span aria-hidden="true"
        className={`absolute ${pencil} flex h-8 w-8 items-center justify-center rounded-full bg-black/65 text-white shadow-md backdrop-blur-sm transition-opacity ${reveal} [@media(hover:none)]:opacity-100`}>
        {busy ? <Spinner size={14} /> : <Pencil size={14} strokeWidth={2.25} />}
      </span>
    </button>
  );
}
