import { useEffect, useRef, useState } from "react";
import { Minus, Plus, Crosshair } from "lucide-react";
import { encode } from "@/lib/encode";
import Dialog from "./Dialog";
import Button from "./Button";

const MAX_ZOOM = 4;
// The crop's outline: a profile photo is round, a circle's photo has the
// corners it has on its page, a banner is a plain rectangle.
const ROUND = { circle: "rounded-full", square: "rounded-[22%]", control: "rounded-[14%]", rect: "rounded-[6px]" };

/**
 * Crop with pan (drag/arrow keys) and zoom (pinch/wheel/slider/+ -). `aspect`
 * is the crop's width over its height (square by default) and `outWidth` the
 * saved picture's width. `preview(view)`, if given, shows how the picture
 * will look while it's being adjusted: `view(width, height)` draws the crop
 * filling a box that size, the way the page will show it.
 */
export default function PhotoCropper({
  file, shape = "circle", aspect = 1, outWidth = 720, title = "Adjust your photo", preview, onCancel, onDone,
}) {
  const [img, setImg] = useState(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 }); // image centre offset from frame centre (px)
  const [busy, setBusy] = useState(false);
  const frameRef = useRef(null);
  const [frame, setFrame] = useState({ w: 300, h: 300 / aspect });
  const pointers = useRef(new Map());
  const gesture = useRef(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const el = new Image();
    el.onload = () => setImg(el);
    el.onerror = () => setFailed(true);
    el.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setFrame({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [img]);

  // zoom 1 = cover.
  const cover = img ? Math.max(frame.w / img.naturalWidth, frame.h / img.naturalHeight) : 1;
  const scale = cover * zoom;
  const dispW = img ? img.naturalWidth * scale : frame.w;
  const dispH = img ? img.naturalHeight * scale : frame.h;
  // Clamp so the image always covers the frame.
  const clamp = (p, z = zoom) => {
    if (!img) return p;
    const s = cover * z;
    const mx = Math.max(0, (img.naturalWidth * s - frame.w) / 2);
    const my = Math.max(0, (img.naturalHeight * s - frame.h) / 2);
    return { x: Math.min(mx, Math.max(-mx, p.x)), y: Math.min(my, Math.max(-my, p.y)) };
  };
  const zoomTo = (z) => {
    const next = Math.min(MAX_ZOOM, Math.max(1, z));
    // Zoom around the frame centre.
    setPos((p) => clamp({ x: (p.x * next) / zoom, y: (p.y * next) / zoom }, next));
    setZoom(next);
  };
  const centre = () => { setZoom(1); setPos({ x: 0, y: 0 }); };

  const onPointerDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    gesture.current = null;
  };
  const onPointerMove = (e) => {
    if (!pointers.current.has(e.pointerId)) return;
    const prev = pointers.current.get(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length >= 2) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (gesture.current) zoomTo(gesture.current.zoom * (dist / gesture.current.dist));
      else gesture.current = { dist, zoom };
      return;
    }
    setPos((p) => clamp({ x: p.x + (e.clientX - prev.x), y: p.y + (e.clientY - prev.y) }));
  };
  const onPointerUp = (e) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) gesture.current = null;
  };
  const onWheel = (e) => { e.preventDefault(); zoomTo(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); };
  const onKeyDown = (e) => {
    const step = e.shiftKey ? 30 : 10;
    const moves = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) { e.preventDefault(); setPos((p) => clamp({ x: p.x + moves[e.key][0], y: p.y + moves[e.key][1] })); }
    if (e.key === "+" || e.key === "=") { e.preventDefault(); zoomTo(zoom + 0.2); }
    if (e.key === "-") { e.preventDefault(); zoomTo(zoom - 0.2); }
  };
  // React registers wheel listeners as passive; preventDefault needs a native one.
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  const save = async () => {
    if (!img) return;
    setBusy(true);
    try {
      // Frame rect in source-image pixels.
      const left = frame.w / 2 + pos.x - dispW / 2;
      const top = frame.h / 2 + pos.y - dispH / 2;
      const canvas = document.createElement("canvas");
      canvas.width = outWidth;
      canvas.height = Math.round(outWidth / aspect);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, -left / scale, -top / scale, frame.w / scale, frame.h / scale, 0, 0, canvas.width, canvas.height);
      const blob = await encode(canvas, "image/jpeg", 0.9);
      await onDone(new File([blob], "photo.jpg", { type: "image/jpeg" }));
    } finally {
      setBusy(false);
    }
  };

  // The crop as it fills a box `w` by `h`, like the picture on its page
  // (object-fit: cover), for the preview.
  const view = (w, h) => {
    const k = Math.max(w / frame.w, h / frame.h);
    return (
      <span className="relative block overflow-hidden bg-black" style={{ width: w, height: h }}>
        {img && (
          <img src={img.src} alt="" draggable={false} className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
            style={{ width: dispW * k, height: dispH * k, transform: `translate(calc(-50% + ${pos.x * k}px), calc(-50% + ${pos.y * k}px))` }} />
        )}
      </span>
    );
  };

  const round = ROUND[shape] || ROUND.circle;
  const wide = aspect > 1;
  return (
    <Dialog title={title} onClose={onCancel} variant="center" size={wide || preview ? "lg" : "sm"}
      footer={(
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy} disabled={!img}>Use photo</Button>
        </div>
      )}>
      {failed ? (
        <p className="text-callout text-danger-text">That image couldn&apos;t be opened. Try another.</p>
      ) : (
        <>
          <p className="mb-3 text-caption text-fg-muted">Drag to position. Pinch or scroll to zoom.</p>
          <div ref={frameRef} tabIndex={0} role="application"
            aria-label="Photo position. Arrow keys move it; plus and minus zoom."
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
            onKeyDown={onKeyDown}
            style={{ aspectRatio: String(aspect) }}
            className={`relative mx-auto w-full ${wide ? "" : "max-w-[320px]"} cursor-grab touch-none select-none overflow-hidden ${shape === "rect" ? "rounded-[6px]" : "rounded-card"} bg-black focus:outline-none focus-visible:ring-2 focus-visible:ring-accent active:cursor-grabbing`}>
            {img ? (
              <img src={img.src} alt="" draggable={false}
                className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
                style={{ width: dispW, height: dispH, transform: `translate(calc(-50% + ${pos.x}px), calc(-50% + ${pos.y}px))` }} />
            ) : (
              <span className="skeleton absolute inset-0" aria-hidden="true" />
            )}
            <span aria-hidden="true" className={`pointer-events-none absolute inset-0 ${round} ring-2 ring-white/80`}
              style={{ boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.55)" }} />
          </div>
          <div className={`mx-auto mt-4 flex items-center gap-3 ${wide ? "" : "max-w-[320px]"}`}>
            <button type="button" onClick={() => zoomTo(zoom - 0.25)} aria-label="Zoom out" className="press rounded-full p-1.5 text-fg-muted hover:text-fg"><Minus size={18} /></button>
            <label htmlFor="crop-zoom" className="sr-only">Zoom</label>
            <input id="crop-zoom" type="range" min="1" max={MAX_ZOOM} step="0.01" value={zoom}
              onChange={(e) => zoomTo(Number(e.target.value))} className="min-w-0 flex-1 accent-[rgb(var(--accent))]" />
            <button type="button" onClick={() => zoomTo(zoom + 0.25)} aria-label="Zoom in" className="press rounded-full p-1.5 text-fg-muted hover:text-fg"><Plus size={18} /></button>
            <button type="button" onClick={centre} className="press inline-flex items-center gap-1 rounded-full px-2 py-1 text-caption font-semibold text-fg-muted hover:text-fg">
              <Crosshair size={14} aria-hidden="true" /> Centre
            </button>
          </div>
          {preview && img && (
            <div aria-hidden="true" className="mt-5">
              <p className="mb-2 text-caption font-semibold text-fg-muted">How it&apos;ll look</p>
              {preview(view)}
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}
