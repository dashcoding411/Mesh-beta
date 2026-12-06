import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Share2 } from "lucide-react";
import { COLLAGE_STYLES, collageFonts, collageMax, drawCollage } from "./collageLayout";
import { downloadFile, shareFiles, slug } from "./rollExport";
import { rollExportWays } from "./rollWays";
import { tsMillis } from "@/data";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import Segmented from "@/components/ui/Segmented";
import { ErrorState, Spinner } from "@/components/ui/States";
import { useToast } from "@/components/ui/toast-context";

const TONES = [{ id: "dark", label: "Dark" }, { id: "light", label: "Light" }];
const TONE_KEY = "mesh:collage-tone";
const readTone = () => { try { return localStorage.getItem(TONE_KEY) === "light" ? "light" : "dark"; } catch { return "dark"; } };

// Each photo is drawn down to about the size the collage needs, so a big one
// is only held at full size for a moment.
const sideFor = (count) => (count <= 2 ? 1500 : count <= 6 ? 1100 : 900);

async function decode(file) {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    return { image: bitmap, done: () => bitmap.close?.() };
  }
  const url = URL.createObjectURL(file);
  const image = await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("That photo couldn't be read."));
    img.src = url;
  });
  return { image, done: () => URL.revokeObjectURL(url) };
}

async function smaller(file, maxSide) {
  const { image, done } = await decode(file);
  try {
    const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { source: canvas, w: canvas.width, h: canvas.height };
  } finally {
    done();
  }
}

/**
 * Makes a collage from the photos picked in a developed roll: a strip, a
 * contact sheet or a spread of prints (features/rolls/collageLayout.js), with joinmesh.social
 * on the bottom border. It's made on this phone and nothing is uploaded; it
 * saves or shares like any other photo. `photos` are in the order picked;
 * `fileFor(id)` fetches one (shared with the select bar, so nothing is
 * fetched twice).
 */
export default function Collage({ roll, photos, fileFor, onClose }) {
  const toast = useToast();
  const ways = rollExportWays();
  const [style, setStyle] = useState(() => (photos.length <= 4 ? "strip" : "grid"));
  const [tone, setToneState] = useState(readTone);
  const [sources, setSources] = useState(null);
  const [loading, setLoading] = useState("");
  const [failed, setFailed] = useState(false);
  const [made, setMade] = useState(null); // { file, url, style, tone }
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(null);

  const setTone = (t) => {
    setToneState(t);
    try { localStorage.setItem(TONE_KEY, t); } catch { /* storage blocked */ }
  };

  // The most any style takes, in the order picked.
  const picked = useMemo(() => photos.slice(0, 9), [photos]);
  // The date on the border: when the first of them was shot (or, failing
  // that, when the roll developed).
  const date = useMemo(() => {
    const times = picked.map((p) => tsMillis(p.createdAt)).filter(Boolean);
    return new Date(times.length ? Math.min(...times) : tsMillis(roll.developAt));
  }, [picked, roll.developAt]);

  // Fetch and shrink the photos, one at a time, saying how far it's got.
  useEffect(() => {
    let live = true;
    const got = [];
    (async () => {
      try {
        await collageFonts();
        const side = sideFor(picked.length);
        for (const [i, p] of picked.entries()) {
          if (!live) return;
          setLoading(`Getting photos: ${i + 1} of ${picked.length}`);
          got.push(await smaller(await fileFor(p.id), side));
        }
        if (live) { setSources(got); setLoading(""); }
      } catch {
        if (live) { setFailed(true); setLoading(""); }
      }
    })();
    return () => {
      live = false;
      got.forEach((s) => { s.source.width = s.source.height = 0; });
    };
  }, [picked, fileFor, attempt]);

  // Draw it whenever the style or paper changes. It's made ready before
  // anything's tapped, so saving or sharing is instant (a share sheet only
  // opens straight after a tap).
  useEffect(() => {
    if (!sources) return undefined;
    let live = true;
    (async () => {
      // A frame first, so the spinner shows while it draws.
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      if (!live) return;
      const canvas = drawCollage({ style, tone, photos: sources, title: roll.title, date });
      try {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
        if (!blob) throw new Error("The collage couldn't be saved as a picture.");
        if (!live) return;
        const file = new File([blob], `${slug(roll.title)}-${style}.jpg`, { type: "image/jpeg" });
        const url = URL.createObjectURL(file);
        setMade((old) => { if (old) URL.revokeObjectURL(old.url); return { file, url, style, tone }; });
      } finally {
        canvas.width = canvas.height = 0;
      }
    })().catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [sources, style, tone, roll.title, date]);
  useEffect(() => { latest.current = made; }, [made]);
  useEffect(() => () => { if (latest.current) URL.revokeObjectURL(latest.current.url); }, []);

  const ready = made && made.style === style && made.tone === tone;
  const save = () => {
    downloadFile(made.file);
    toast({ title: "Collage saved", body: "Look in your downloads." });
  };
  const share = async () => {
    try {
      const outcome = await shareFiles([made.file]);
      if (outcome === "blocked") toast({ title: "Tap again to open the share sheet" });
    } catch { toast({ tone: "error", title: "Couldn't share the collage" }); }
  };

  const max = collageMax(style);
  const leftOut = photos.length > max ? photos.length - max : 0;

  return (
    <Dialog title="Make a collage" onClose={onClose} variant="full" size="lg"
      footer={
        <div className="grid auto-cols-fr grid-flow-col gap-2">
          {ways.save === "sheet" ? (
            <Button variant="primary" icon={Share2} disabled={!ready} onClick={share}>Save or share</Button>
          ) : (
            <>
              <Button variant="primary" icon={Download} disabled={!ready} onClick={save}>Save</Button>
              {ways.share && <Button icon={Share2} disabled={!ready} onClick={share}>Share</Button>}
            </>
          )}
        </div>
      }>
      <div className="flex min-h-[40vh] items-center justify-center rounded-card bg-surface-2 p-3">
        {failed ? (
          <ErrorState compact title="Couldn't make the collage" body="Check your connection and try again."
            onRetry={() => { setFailed(false); setSources(null); setMade(null); setAttempt((n) => n + 1); }} />
        ) : made ? (
          <div className="relative">
            <img src={made.url} alt={`A ${COLLAGE_STYLES.find((s) => s.id === made.style)?.label.toLowerCase()} collage of photos from ${roll.title}`}
              className={`mx-auto block max-h-[52vh] w-auto max-w-full rounded-[4px] shadow-overlay transition-opacity ${ready ? "" : "opacity-60"}`} />
            {!ready && <span className="absolute inset-0 flex items-center justify-center" role="status" aria-label="Making the collage"><Spinner /></span>}
          </div>
        ) : (
          <p className="flex items-center gap-2 text-callout text-fg-muted" role="status"><Spinner size={16} /> {loading || "Making the collage"}</p>
        )}
      </div>

      <div className="mt-4 space-y-3">
        <Segmented label="Style" value={style} onChange={setStyle} options={COLLAGE_STYLES.map((s) => ({ id: s.id, label: s.label }))} />
        <Segmented label="Paper" value={tone} onChange={setTone} options={TONES} />
        <p className="text-caption text-fg-subtle">
          {leftOut
            ? `A ${style === "strip" ? "strip" : style === "prints" ? "spread of prints" : "grid"} takes ${max}, so it uses the first ${max} you picked.`
            : "Made on your phone, with joinmesh.social on the bottom. Nothing is uploaded."}
        </p>
      </div>
    </Dialog>
  );
}
