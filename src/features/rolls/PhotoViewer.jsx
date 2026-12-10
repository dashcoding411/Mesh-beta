import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Share2, Trash2, X } from "lucide-react";
import { rollPhotoFile } from "@/data";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import MediaImg from "@/components/ui/MediaImg";
import { useToast } from "@/components/ui/toast-context";
import { useBackToClose } from "@/lib/hooks/useBackToClose";
import { useFocusTrap } from "@/lib/hooks/useFocusTrap";
import { downloadFile, shareFiles } from "./rollExport";
import { rollExportWays } from "./rollWays";

/**
 * A roll's photos full screen, one at a time. `name(uid)` is who took one,
 * `fileName(photo)` what to call it when it's saved; `onDelete(photo)` and
 * `onPost(photo)` resolve once it's done.
 */
export default function PhotoViewer({ photos, index, onIndex, onClose, name, fileName, canDelete, onDelete, onPost }) {
  const toast = useToast();
  const p = photos[index];
  const ways = rollExportWays();
  const touch = useRef(null);
  const trap = useFocusTrap();
  useBackToClose(onClose);
  const [deleting, setDeleting] = useState(null); // a photo id, while asking whether they're sure
  const [busy, setBusy] = useState("");
  const go = useCallback((d) => onIndex((i) => Math.min(photos.length - 1, Math.max(0, i + d))), [onIndex, photos.length]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); }
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [go, onClose]);

  // The photos either side, so a swipe doesn't wait for them.
  useEffect(() => {
    for (const { url } of [photos[index + 1], photos[index - 1]].filter(Boolean)) {
      if (/^https?:/.test(url)) new Image().src = url;
    }
  }, [photos, index]);

  // The photo as a file, fetched once: the share sheet only opens soon after
  // a tap, so where there is one the file is fetched as the photo is shown.
  const held = useRef(null);
  const file = useCallback(() => {
    if (held.current?.id !== p.id) held.current = { id: p.id, made: rollPhotoFile(p, fileName(p)) };
    return held.current.made;
  }, [p, fileName]);
  const sheet = ways.share;
  useEffect(() => { if (sheet) file().catch(() => { held.current = null; }); }, [sheet, file]);

  const save = async () => {
    try { downloadFile(await file()); }
    catch { held.current = null; toast({ tone: "error", title: "Couldn't save that photo", body: "Check your connection and try again." }); }
  };
  const share = async () => {
    try {
      if (await shareFiles([await file()]) === "blocked") toast({ title: "Tap again to open the share sheet" });
    } catch { held.current = null; toast({ tone: "error", title: "Couldn't share that photo", body: "Check your connection and try again." }); }
  };
  const run = async (what, work) => {
    setBusy(what);
    try { await work(p); } finally { setBusy(""); setDeleting(null); }
  };

  return (
    <div ref={trap} role="dialog" aria-modal="true" aria-label="Photo" className="fixed inset-0 z-[55] flex flex-col bg-black text-white anim-fade"
      onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => { const dx = e.changedTouches[0].clientX - (touch.current ?? 0); if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); touch.current = null; }}>
      <div className="flex items-center gap-2 px-2 pt-safe">
        <button type="button" onClick={onClose} aria-label="Close" className="press flex h-11 w-11 items-center justify-center rounded-full"><X size={24} aria-hidden="true" /></button>
        <p className="min-w-0 flex-1 truncate text-callout font-semibold">{name(p.authorId)}</p>
        <p className="pr-3 text-caption text-white/60 tabular">{index + 1} / {photos.length}</p>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2">
        <MediaImg key={p.id} src={p.url} preview={p.thumb} alt={`Photo by ${name(p.authorId)}`}
          className={p.thumb ? "h-full w-full object-contain" : "max-h-full max-w-full object-contain"} placeholderClass="aspect-[3/4] h-full max-h-full" />
        {index > 0 && <button type="button" onClick={() => go(-1)} aria-label="Previous photo" className="press absolute left-2 hidden h-11 w-11 items-center justify-center rounded-full bg-white/15 md:flex"><ChevronLeft size={24} aria-hidden="true" /></button>}
        {index < photos.length - 1 && <button type="button" onClick={() => go(1)} aria-label="Next photo" className="press absolute right-2 hidden h-11 w-11 items-center justify-center rounded-full bg-white/15 md:flex"><ChevronRight size={24} aria-hidden="true" /></button>}
      </div>
      <div className="flex items-center justify-center gap-2 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
        {deleting === p.id ? (
          <>
            <p className="mr-auto text-callout">Delete this photo?</p>
            <Button className="!bg-white/15 !text-white" onClick={() => setDeleting(null)}>Keep</Button>
            <Button variant="danger" loading={busy === "delete"} onClick={() => run("delete", onDelete)}>Delete</Button>
          </>
        ) : (
          <>
            {/* An iPhone saves to Photos from the share sheet, so there it's one button. */}
            {ways.save === "sheet" ? (
              <Button className="!bg-white/15 !text-white" icon={Share2} onClick={share}>Save or share</Button>
            ) : (
              <>
                <Button className="!bg-white/15 !text-white" icon={Download} onClick={save}>Save</Button>
                {ways.share && <Button className="!bg-white/15 !text-white" icon={Share2} onClick={share}>Share</Button>}
              </>
            )}
            <Button variant="primary" loading={busy === "post"} onClick={() => run("post", onPost)}>Post</Button>
            {canDelete(p) && <IconButton icon={Trash2} label="Delete photo" tone="overlay" onClick={() => setDeleting(p.id)} />}
          </>
        )}
      </div>
    </div>
  );
}
