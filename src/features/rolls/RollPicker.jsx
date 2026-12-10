import { useEffect, useState } from "react";
import { Aperture, ArrowLeft, Check, ChevronRight } from "lucide-react";
import { fetchMyRolls, fetchRollPhotos, isDeveloped, me, pickedRollFiles, tsMillis, MAX_SLIDES } from "@/data";
import Dialog from "@/components/ui/Dialog";
import Button from "@/components/ui/Button";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/States";
import RollPrint from "./RollPrint";

/**
 * Roll photos to pick for a post: tap to add, tap again to take out. Each
 * shows its number in the order picked, which is the post's order (it can
 * still be changed in the composer). Up to `max`.
 *
 * With `select`, any number can be picked, to save or share as well as
 * post: the numbers show while there are few enough to post, then ticks.
 */
export function PickablePhotos({ photos, picked, onChange, max = MAX_SLIDES, select = false }) {
  const limit = select ? Infinity : max;
  const at = new Map(picked.map((id, i) => [id, i]));
  const numbered = !select || picked.length <= MAX_SLIDES;
  const toggle = (id) => onChange(at.has(id) ? picked.filter((x) => x !== id) : picked.length < limit ? [...picked, id] : picked);
  return (
    <ul className="grid grid-cols-3 gap-1" aria-label={select ? "Photos to select" : "Photos to pick"}>
      {photos.map((p) => {
        const n = at.has(p.id) ? at.get(p.id) : -1;
        const on = n >= 0;
        const full = !on && picked.length >= limit;
        const label = select
          ? on ? `Selected${numbered ? `, number ${n + 1}` : ""}. Tap to take it out` : "Select this photo"
          : on ? `Photo ${n + 1} in your post. Tap to take it out` : full ? `You've picked ${max}, the most a post can have` : "Add to your post";
        return (
          <li key={p.id}>
            <button type="button" onClick={() => toggle(p.id)} disabled={full} aria-pressed={on} aria-label={label}
              className="press relative block aspect-[3/4] w-full overflow-hidden rounded-[4px] bg-surface-2 disabled:opacity-40">
              <RollPrint photo={p} className={`transition-transform duration-standard ${on ? "scale-[0.9] rounded-[4px]" : ""}`} />
              <span aria-hidden="true"
                className={`absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white text-[12px] font-bold tabular shadow ${on ? "bg-accent text-white" : "bg-black/25"}`}>
                {on ? (numbered ? n + 1 : <Check size={14} strokeWidth={3} />) : ""}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Shown while photos someone else took are picked. */
export function OthersNote({ photos, picked }) {
  const others = picked.some((id) => photos.find((p) => p.id === id)?.authorId !== me());
  if (!others) return null;
  return <p className="text-caption text-fg-subtle">Sharing a photo someone else took? Check they're happy for it to be shared.</p>;
}

/**
 * From the composer: pick one of your developed rolls, then its photos.
 * `room` is how many more the post can take. Calls `onPick(files)`.
 */
export function RollPhotoPicker({ room = MAX_SLIDES, onClose, onPick }) {
  const [rolls, setRolls] = useState(null);
  const [roll, setRoll] = useState(null);
  const [photos, setPhotos] = useState(null);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState(false); // the rolls, or a roll's photos, couldn't be fetched
  const [attempt, setAttempt] = useState(0);

  // Your developed rolls, then the photos on the one you pick.
  useEffect(() => {
    let live = true;
    (roll
      ? fetchRollPhotos(roll.id).then((list) => { if (live) setPhotos(list); })
      : fetchMyRolls().then((list) => { if (live) setRolls(list.filter((r) => isDeveloped(r) && (r.photoCount || 0) > 0)); })
    ).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [roll, attempt]);

  const openRoll = (r) => {
    setRoll(r);
    setPhotos(null);
    setPicked([]);
    setFailed(false);
  };
  const retry = () => { setFailed(false); setAttempt((n) => n + 1); };
  const add = async () => {
    setBusy(true);
    setError("");
    try { onPick(await pickedRollFiles(photos, picked)); }
    catch { setError("Couldn't get those photos. Check your connection and try again."); setBusy(false); }
  };

  return (
    <Dialog title={roll ? roll.title : "Photos from a roll"} onClose={onClose} size="lg"
      footer={roll && photos?.length ? (
        <div className="space-y-2">
          <OthersNote photos={photos} picked={picked} />
          {error && <p className="text-caption text-danger-text" role="alert">{error}</p>}
          <div className="flex items-center gap-3">
            <Button variant="ghost" icon={ArrowLeft} onClick={() => openRoll(null)}>Rolls</Button>
            <span className="flex-1 text-caption text-fg-subtle tabular">{picked.length} of up to {room}</span>
            <Button variant="primary" icon={Check} disabled={!picked.length} loading={busy} onClick={add}>
              Add {picked.length || ""} {picked.length === 1 ? "photo" : "photos"}
            </Button>
          </div>
        </div>
      ) : null}>
      {failed && (roll ? photos : rolls) === null && (
        <ErrorState compact title={roll ? "Couldn't load the photos" : "Couldn't load your rolls"} onRetry={retry} />
      )}
      {!failed && !roll && rolls === null && <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 !rounded-card" />)}</div>}
      {!roll && rolls?.length === 0 && (
        <EmptyState compact icon={Aperture} title="No developed rolls yet" body="Photos from your developed rolls show here." />
      )}
      {!roll && rolls?.length > 0 && (
        <ul className="space-y-2">
          {rolls.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => openRoll(r)}
                className="press flex w-full items-center gap-3 rounded-card border border-line bg-surface p-3 text-left hover:bg-surface-2">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-[#111114] text-[#ff9b2f]"><Aperture size={22} aria-hidden="true" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-callout font-semibold">{r.title}</span>
                  <span className="block text-caption text-fg-subtle">
                    {r.photoCount} {r.photoCount === 1 ? "photo" : "photos"} · developed {new Date(tsMillis(r.developAt)).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                  </span>
                </span>
                <ChevronRight size={18} className="text-fg-subtle" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {!failed && roll && photos === null && <div className="grid grid-cols-3 gap-1">{Array.from({ length: 9 }, (_, i) => <Skeleton key={i} className="aspect-[3/4] !rounded-[4px]" />)}</div>}
      {roll && photos?.length === 0 && <EmptyState compact icon={Aperture} title="No photos in this roll" />}
      {roll && photos?.length > 0 && (
        <>
          <p className="mb-3 text-caption text-fg-subtle">Tap photos in the order you want them.</p>
          <PickablePhotos photos={photos} picked={picked} onChange={setPicked} max={room} />
        </>
      )}
    </Dialog>
  );
}
