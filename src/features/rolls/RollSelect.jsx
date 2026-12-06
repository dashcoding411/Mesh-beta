import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, LayoutGrid, Send, Share2 } from "lucide-react";
import { rollPhotoFile, MAX_SLIDES } from "@/data";
import { downloadFile, exportName, inParts, shareFiles } from "./rollExport";
import { rollExportWays } from "./rollWays";
import Button from "@/components/ui/Button";
import { Spinner } from "@/components/ui/States";
import { useToast } from "@/components/ui/toast-context";
import { OthersNote } from "./RollPicker";
import Collage from "./Collage";

// Photos per share sheet. A whole roll at once is a lot for a phone to hand
// over, so a bigger selection goes in parts, each from its own tap.
const SHARE_PART = 40;
// A selection up to this size is fetched as it's made, so the share sheet
// can open straight from the tap (browsers only allow it soon after one).
const PREFETCH = 30;
// Between downloads, so a browser doesn't drop any of a run of them.
const GAP_MS = 350;

const photosWord = (n) => `${n} ${n === 1 ? "photo" : "photos"}`;

// One of the bar's actions: an icon over a short label, so four fit across a phone.
function Action({ icon: Icon, label, primary = false, disabled = false, loading = false, onClick }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled || loading} aria-busy={loading || undefined}
      className={`press flex min-h-[58px] min-w-0 flex-col items-center justify-center gap-1 rounded-control px-1.5 text-caption font-semibold
        disabled:cursor-not-allowed disabled:opacity-50 ${primary
        ? "bg-accent text-white shadow-raised hover:bg-accent-hover"
        : "border border-line-strong bg-surface-2 text-fg hover:bg-surface-3"}`}>
      {loading ? <Spinner size={20} /> : <Icon size={20} strokeWidth={2} aria-hidden="true" />}
      <span className="max-w-full truncate leading-tight">{label}</span>
    </button>
  );
}

/**
 * The bar under a developed roll while photos are being selected: save them
 * to the device, hand them to the share sheet, or post them. `picked` is the
 * selected ids in the order tapped; `shown` is what the grid is showing
 * (everyone's, or one person's), which is what "Select all" takes.
 */
export function SelectBar({ roll, photos, shown, picked, onPick, onClose, onPost, posting }) {
  const toast = useToast();
  const { save, share } = rollExportWays();
  const [job, setJob] = useState(""); // what's being done right now, in words
  const [next, setNext] = useState(null); // { label, run }: a step that needs a tap of its own
  const [collage, setCollage] = useState(false);
  const stopped = useRef(false);
  const files = useRef(new Map()); // photo id -> Promise<File>
  const place = useMemo(() => new Map(photos.map((p, i) => [p.id, i])), [photos]);
  useEffect(() => () => { stopped.current = true; }, []);

  // Each photo is fetched once however many times it's asked for, and named
  // by its place in the roll, so the files sort in the order they were shot.
  const fileFor = useCallback((id) => {
    if (!files.current.has(id)) {
      const i = place.get(id);
      const made = rollPhotoFile(photos[i], exportName(roll.title, i + 1, photos.length));
      made.catch(() => files.current.delete(id));
      files.current.set(id, made);
    }
    return files.current.get(id);
  }, [photos, place, roll.title]);

  // Let go of what's been unselected, and fetch a small selection as it's made.
  useEffect(() => {
    const on = new Set(picked);
    for (const id of [...files.current.keys()]) if (!on.has(id)) files.current.delete(id);
    if ((save === "sheet" || share) && picked.length <= PREFETCH) picked.forEach((id) => { fileFor(id).catch(() => {}); });
  }, [picked, fileFor, save, share]);

  const stop = () => { stopped.current = true; setJob(""); setNext(null); };
  const couldnt = (title) => {
    setJob("");
    if (!stopped.current) toast({ tone: "error", title, body: "Check your connection and try again." });
  };

  // Four at a time, saying how far it's got.
  const gather = async (ids) => {
    const out = [];
    for (let i = 0; i < ids.length; i += 4) {
      if (stopped.current) throw new Error("stopped");
      const some = ids.slice(i, i + 4);
      setJob(`Getting photos: ${i + some.length} of ${ids.length}`);
      out.push(...await Promise.all(some.map(fileFor)));
    }
    return out;
  };

  // One share sheet per part. `ready` is a part already fetched.
  const sharePart = async (groups, i, ready) => {
    stopped.current = false;
    setNext(null);
    const part = groups.length > 1 ? ` (part ${i + 1} of ${groups.length})` : "";
    try {
      const batch = ready || await gather(groups[i]);
      if (stopped.current) return;
      setJob("");
      const outcome = await shareFiles(batch);
      const again = { label: `Share ${photosWord(batch.length)}${part}`, run: () => sharePart(groups, i, batch) };
      // Fetching took longer than a browser allows between a tap and its
      // share sheet. The photos are here now, so the next tap opens it.
      if (outcome === "blocked") setNext(again);
      // Closed without choosing anything: one part of several is offered
      // again; a selection that fits in one just goes back to the bar.
      else if (outcome === "dismissed") { if (groups.length > 1) setNext(again); }
      else if (i + 1 < groups.length) {
        setNext({ label: `Next ${photosWord(groups[i + 1].length)} (part ${i + 2} of ${groups.length})`, run: () => sharePart(groups, i + 1) });
      } else onClose();
    } catch {
      couldnt("Couldn't get those photos");
    }
  };
  const startShare = () => sharePart(inParts(picked, SHARE_PART), 0);

  // Downloads, one after another: each photo is fetched, saved and let go of,
  // so a whole roll doesn't have to fit in memory.
  const saveAll = async () => {
    stopped.current = false;
    const ids = [...picked];
    let done = 0;
    try {
      for (const id of ids) {
        if (stopped.current) return;
        setJob(`Saving ${done + 1} of ${ids.length}`);
        downloadFile(await fileFor(id));
        files.current.delete(id);
        done += 1;
        if (done < ids.length) await new Promise((r) => setTimeout(r, GAP_MS));
      }
      setJob("");
      toast({ title: `Saved ${photosWord(done)}`, body: "Look in your downloads." });
      onClose();
    } catch {
      couldnt(done ? `Saved ${done} of ${ids.length}, then it stopped` : "Couldn't save those photos");
    }
  };

  const n = picked.length;
  const working = !!job;
  const on = new Set(picked);
  const all = shown.length > 0 && shown.every((p) => on.has(p.id));

  return (
    <div className="fixed inset-x-0 bottom-0 z-nav border-t border-line bg-canvas/95 px-4 pb-safe pt-3 backdrop-blur glass-solid">
      <div className="mx-auto max-w-2xl space-y-2 pb-3">
        <OthersNote photos={photos} picked={picked} />
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={working || next ? stop : onClose}>{working ? "Stop" : next ? "Back" : "Cancel"}</Button>
          <span className="flex min-w-0 flex-1 items-center gap-2 text-caption text-fg-subtle tabular" role="status">
            {working && <Spinner size={14} />}
            <span className="truncate">{job || (n ? `${n} selected` : "None selected yet")}</span>
          </span>
          {!working && !next && (
            <Button variant="ghost" size="sm" onClick={() => onPick(all ? [] : shown.map((p) => p.id))}>{all ? "Clear" : "Select all"}</Button>
          )}
        </div>
        {next ? (
          <Button variant="primary" full icon={Share2} onClick={next.run}>{next.label}</Button>
        ) : (
          <div className="grid auto-cols-fr grid-flow-col gap-2">
            {save === "sheet" ? (
              <Action icon={Share2} label="Save or share" disabled={!n || working} onClick={startShare} />
            ) : (
              <>
                <Action icon={Download} label="Save" disabled={!n || working} onClick={saveAll} />
                {share && <Action icon={Share2} label="Share" disabled={!n || working} onClick={startShare} />}
              </>
            )}
            <Action icon={LayoutGrid} label="Collage" disabled={!n || working} onClick={() => setCollage(true)} />
            <Action icon={Send} label="Post" primary disabled={!n || n > MAX_SLIDES || working} loading={posting} onClick={onPost} />
          </div>
        )}
        {n > MAX_SLIDES && !next && (
          <p className="text-caption text-fg-subtle">A post takes up to {MAX_SLIDES} photos. Save or share as many as you like.</p>
        )}
      </div>
      {collage && (
        <Collage roll={roll} photos={picked.map((id) => photos[place.get(id)]).filter(Boolean)} fileFor={fileFor} onClose={() => setCollage(false)} />
      )}
    </div>
  );
}
