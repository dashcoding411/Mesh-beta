import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Aperture, ListChecks } from "lucide-react";
import { deleteRollPhoto, fetchRollPhotos, markRollSeen, MAX_SLIDES, me, pickedRollFiles, rollPhotoFile, rollSeen, tsMillis } from "@/data";
import { useShell } from "@/app/shell/ShellContext";
import Button from "@/components/ui/Button";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/States";
import { useToast } from "@/components/ui/toast-context";
import { motionReduced } from "@/lib/appearance";
import { useLiveCards } from "@/lib/profileCache";
import PhotoViewer from "./PhotoViewer";
import { ManageDialogs, RollMenu } from "./RollDialogs";
import { exportName } from "./rollExport";
import RollFrame from "./RollFrame";
import { PickablePhotos } from "./RollPicker";
import RollPrint from "./RollPrint";
import { SelectBar } from "./RollSelect";
import SavingShots from "./SavingShots";
import { useUnsavedShots } from "./useRollShots";

// Photos fetched lately this visit, so opening a roll again shows them at
// once, and doesn't ask Firestore for every one again.
const fetched = new Map(); // roll id -> { photos, at }
const FRESH_MS = 5 * 60_000;
const keep = (rollId, photos, at = fetched.get(rollId)?.at) => { fetched.set(rollId, { photos, at }); return photos; };

/** A developed roll: the contact sheet. */
export default function Developed({ roll, onChange }) {
  const toast = useToast();
  const { openComposer } = useShell();
  const [photos, setPhotos] = useState(() => fetched.get(roll.id)?.photos || null);
  // The photos couldn't be fetched: said so, with a way to try again, rather
  // than shown as a roll nobody shot anything on.
  const [failed, setFailed] = useState(false);
  const [whose, setWho] = useState("all");
  const [open, setOpen] = useState(null); // index into shown
  const [dialog, setDialog] = useState(null);
  // Selecting photos to save, share or post: their ids, in the order tapped (null when not selecting).
  const [picking, setPicking] = useState(null);
  const [posting, setPosting] = useState(false);
  // The first time this device opens it, the prints develop in front of you.
  const [reveal] = useState(() => !rollSeen(roll.id) && !motionReduced());
  const owner = roll.ownerId === me();

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setPhotos(keep(roll.id, await fetchRollPhotos(roll.id), Date.now()));
      markRollSeen(roll.id);
    } catch {
      setFailed(true);
    }
  }, [roll.id]);
  useEffect(() => {
    const at = fetched.get(roll.id)?.at || 0;
    if (Date.now() - at > FRESH_MS) load();
  }, [roll.id, load]);
  // Shots of yours that were still saving when it developed show once they have.
  const { unsaved } = useUnsavedShots(roll.id);
  const before = useRef(unsaved);
  useEffect(() => {
    if (before.current && !unsaved) load();
    before.current = unsaved;
  }, [unsaved, load]);

  const counts = useMemo(() => {
    const m = new Map();
    for (const p of photos || []) m.set(p.authorId, (m.get(p.authorId) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [photos]);
  const members = roll.members || [];
  const people = useLiveCards([...new Set([...counts.map(([id]) => id), ...members])]);
  // Back to everyone's once the person picked has no photos left (their last one was deleted).
  const who = whose === "all" || counts.some(([id]) => id === whose) ? whose : "all";
  const shown = useMemo(() => (photos || []).filter((p) => who === "all" || p.authorId === who), [photos, who]);
  const place = useMemo(() => new Map((photos || []).map((p, i) => [p.id, i])), [photos]);
  const fileName = (p) => exportName(roll.title, (place.get(p.id) ?? 0) + 1, photos?.length || 1);
  const name = (uid) => (uid === me() ? "You" : `@${people.get(uid)?.username || "someone"}`);
  const date = new Date(tsMillis(roll.developAt)).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });

  const postPicked = async () => {
    if (!picking?.length || picking.length > MAX_SLIDES) return;
    setPosting(true);
    try {
      const files = await pickedRollFiles(photos, picking);
      setPicking(null);
      openComposer({ kind: "post", files });
    } catch { toast({ tone: "error", title: "Couldn't get those photos", body: "Check your connection and try again." }); }
    finally { setPosting(false); }
  };
  const postOne = async (p) => {
    try {
      const file = await rollPhotoFile(p);
      setOpen(null);
      openComposer({ kind: "post", files: [file] });
    } catch { toast({ tone: "error", title: "Couldn't open that photo", body: "Check your connection and try again." }); }
  };
  const remove = async (p) => {
    try {
      await deleteRollPhoto(roll, p);
      setPhotos((prev) => keep(roll.id, prev.filter((x) => x.id !== p.id)));
      setOpen(null);
      toast({ title: "Photo deleted" });
    } catch { toast({ tone: "error", title: "Couldn't delete that photo", body: "Check your connection and try again." }); }
  };

  return (
    <RollFrame title={roll.title} right={<RollMenu roll={roll} owner={owner} onChange={onChange} onDialog={setDialog} />}>
      <div className="text-center">
        <p className="text-caption font-semibold uppercase tracking-wider text-accent-text">Developed {date}</p>
        <h1 className="mt-1 font-display text-title-1">{roll.title}</h1>
        <p className="mt-1 text-callout text-fg-muted">
          {photos ? `${photos.length} ${photos.length === 1 ? "photo" : "photos"} by ${counts.length} ${counts.length === 1 ? "person" : "people"}` : " "}
        </p>
        <SavingShots rollId={roll.id} className="mt-2 text-fg-muted" />
      </div>

      {counts.length > 1 && (
        <div className="-mx-4 mt-5 flex gap-2 overflow-x-auto px-4 no-scrollbar md:mx-0 md:px-0" role="radiogroup" aria-label="Whose photos">
          {[["all", photos.length], ...counts].map(([id, n]) => (
            <button key={id} type="button" role="radio" aria-checked={who === id} onClick={() => setWho(id)}
              className={`press inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-caption font-semibold ${who === id ? "bg-fg text-canvas" : "bg-surface-2 text-fg-muted hover:bg-surface-3"}`}>
              {id === "all" ? "Everyone" : name(id)} <span className="opacity-60 tabular">{n}</span>
            </button>
          ))}
        </div>
      )}

      {shown.length > 0 && !picking && (
        <div className="mt-4 flex justify-center">
          <Button icon={ListChecks} onClick={() => setPicking([])}>Select photos</Button>
        </div>
      )}

      {failed && photos === null && (
        <ErrorState compact title="Couldn't load the photos" body="Your photos are safe. Check your connection and try again." onRetry={load} />
      )}
      {!failed && photos === null && <div className="mt-5 grid grid-cols-3 gap-1">{Array.from({ length: 9 }, (_, i) => <Skeleton key={i} className="aspect-[3/4] !rounded-[4px]" />)}</div>}
      {photos?.length === 0 && !unsaved && <EmptyState compact icon={Aperture} title="Nobody shot anything" body="This roll developed empty." />}
      {shown.length > 0 && picking && (
        <div className="mt-5 pb-44">
          <p className="mb-3 text-center text-caption text-fg-subtle">
            Tap the photos you want, then save, share or post them. A post takes up to {MAX_SLIDES}, in the order you tap.
          </p>
          <PickablePhotos select photos={shown} picked={picking} onChange={setPicking} />
        </div>
      )}
      {picking && photos && (
        <SelectBar roll={roll} photos={photos} shown={shown} picked={picking} onPick={setPicking}
          onClose={() => setPicking(null)} onPost={postPicked} posting={posting} />
      )}
      {shown.length > 0 && !picking && (
        <ul className="mt-5 grid grid-cols-3 gap-1" aria-label="Photos">
          {shown.map((p, i) => (
            <li key={p.id} className={reveal ? "roll-print" : ""} style={reveal ? { animationDelay: `${Math.min(i, 40) * 90}ms` } : undefined}>
              <button type="button" onClick={() => setOpen(i)} aria-label={`Photo ${i + 1} by ${name(p.authorId)}`}
                className="press block aspect-[3/4] w-full overflow-hidden rounded-[4px] bg-surface-2">
                <RollPrint photo={p} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {open !== null && shown[open] && (
        <PhotoViewer photos={shown} index={open} onIndex={setOpen} onClose={() => setOpen(null)} name={name} fileName={fileName}
          canDelete={(p) => p.authorId === me() || owner} onDelete={remove} onPost={postOne} />
      )}
      <ManageDialogs roll={roll} dialog={dialog} onDialog={setDialog} onChange={onChange} people={people} />
    </RollFrame>
  );
}
