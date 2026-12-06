import { useEffect, useRef, useState } from "react";
import { Pause, Play, RefreshCw, Trash2, Volume2, VolumeX } from "lucide-react";
import { TRAILER_SECONDS } from "@/data";
import { formatDuration, spokenDuration } from "@/lib/format";
import { filmstrip } from "@/lib/videoFile";
import Button from "@/components/ui/Button";
import Segmented from "@/components/ui/Segmented";

const FRAMES = 10;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * The picked video, the way TikTok and Instagram show it before posting: a
 * full player with its own controls, and a strip of frames from it for
 * choosing the cover (and, for a long Flick, the 30-second trailer).
 * `cover` and `trailer` are times in seconds.
 */
export default function VideoStudio({ file, src, duration, info, long, cover, onCover, trailer, onTrailer, onReplace, onRemove, busy }) {
  const video = useRef(null);
  const strip = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [time, setTime] = useState(0);
  const [frames, setFrames] = useState([]);
  const [mode, setMode] = useState("cover");
  const trailerMode = long && mode === "trailer";
  const portrait = info.height ? info.height > info.width : !long;
  const known = duration > 0;

  useEffect(() => {
    const got = [];
    return filmstrip(file, FRAMES, (i, url) => { got[i] = url; setFrames([...got]); });
  }, [file]);

  // React doesn't keep the muted attribute in step, so it's set directly.
  useEffect(() => { if (video.current) video.current.muted = muted; }, [muted]);

  const seek = (t) => { if (video.current) video.current.currentTime = t; setTime(t); };
  const play = () => video.current?.play().catch(() => {});
  const pause = () => video.current?.pause();

  // Choosing a cover stops on that frame; the trailer plays on a loop.
  const pickMode = (m) => {
    setMode(m);
    if (m === "trailer") { seek(trailer); play(); } else { pause(); seek(cover); }
  };
  const onTime = () => {
    const el = video.current;
    if (!el) return;
    if (trailerMode && (el.currentTime < trailer || el.currentTime >= trailer + TRAILER_SECONDS)) el.currentTime = trailer;
    setTime(el.currentTime);
  };

  // Dragging along the strip: the cover frame follows the finger, or the
  // trailer's window centres on it.
  const at = (clientX) => {
    const r = strip.current.getBoundingClientRect();
    return clamp((clientX - r.left) / r.width, 0, 1);
  };
  const setFromStrip = (f) => {
    if (trailerMode) {
      const start = Math.round(clamp(f * duration - TRAILER_SECONDS / 2, 0, Math.max(0, duration - TRAILER_SECONDS)));
      onTrailer(start);
      seek(start);
    } else {
      // The box is a frame wide; its middle follows the pointer.
      const box = 100 / FRAMES;
      const t = clamp((f * 100 - box / 2) / (100 - box), 0, 1) * duration;
      onCover(t);
      pause();
      seek(t);
    }
  };
  const onPointerDown = (e) => {
    if (busy || !known) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setFromStrip(at(e.clientX));
  };
  const onPointerMove = (e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) setFromStrip(at(e.clientX)); };
  const onPointerUp = () => { if (trailerMode) play(); };
  const onKeyDown = (e) => {
    const step = (trailerMode ? 1 : 0.5) * (e.shiftKey ? 10 : 1);
    const now = trailerMode ? trailer : cover;
    const max = trailerMode ? Math.max(0, duration - TRAILER_SECONDS) : duration;
    const next = { ArrowLeft: now - step, ArrowDown: now - step, ArrowRight: now + step, ArrowUp: now + step, Home: 0, End: max }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const t = clamp(next, 0, max);
    if (trailerMode) { onTrailer(Math.round(t)); seek(Math.round(t)); } else { onCover(t); pause(); seek(t); }
  };

  const coverLeft = known ? (cover / duration) * (100 - 100 / FRAMES) : 0;
  const windowLeft = known ? (trailer / duration) * 100 : 0;
  const windowWidth = known ? Math.min(100, (TRAILER_SECONDS / duration) * 100) : 100;
  const backdrop = frames[Math.round(known ? (cover / duration) * (FRAMES - 1) : 0)] || frames.find(Boolean);

  return (
    <div>
      <div className={`relative w-full overflow-hidden rounded-card bg-black ${portrait ? "h-[min(56vh,540px)]" : "aspect-video"}`}>
        {backdrop && (
          <img src={backdrop} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-50 blur-2xl" />
        )}
        <video ref={video} src={src} autoPlay loop={!trailerMode} playsInline preload="auto" muted
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onTimeUpdate={onTime}
          onEnded={() => { if (trailerMode) { seek(trailer); play(); } }}
          aria-label="Your video" className="absolute inset-0 h-full w-full object-contain" />
        <button type="button" onClick={() => (playing ? pause() : play())} aria-label={playing ? "Pause" : "Play"}
          className="group absolute inset-0 flex items-center justify-center focus-visible:outline-none">
          <span className={`flex h-16 w-16 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm transition-opacity group-focus-visible:ring-2 group-focus-visible:ring-white ${playing ? "opacity-0 group-focus-visible:opacity-100" : "opacity-100"}`}>
            {playing ? <Pause size={28} fill="currentColor" aria-hidden="true" /> : <Play size={28} fill="currentColor" className="translate-x-0.5" aria-hidden="true" />}
          </span>
        </button>
        <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-black/55 px-2.5 py-1 text-label font-semibold text-white backdrop-blur-sm">
          {long ? "Long Flick" : "Flick"}{known ? ` · ${formatDuration(duration)}` : ""}
        </span>
        <button type="button" onClick={() => setMuted((m) => !m)} aria-label={muted ? "Turn the sound on" : "Turn the sound off"} aria-pressed={!muted}
          className="press absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm">
          {muted ? <VolumeX size={17} aria-hidden="true" /> : <Volume2 size={17} aria-hidden="true" />}
        </button>
        {known && (
          <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 bg-gradient-to-t from-black/70 to-transparent px-3 pb-2.5 pt-8 text-white">
            <span className="shrink-0 text-label font-semibold tabular">{formatDuration(time)} / {formatDuration(duration)}</span>
            <label className="sr-only" htmlFor="studio-seek">Play from</label>
            <input id="studio-seek" type="range" min={0} max={duration} step={0.1} value={Math.min(time, duration)}
              onChange={(e) => seek(Number(e.target.value))} aria-valuetext={formatDuration(time)}
              className="h-1 min-w-0 flex-1 cursor-pointer accent-white" />
          </div>
        )}
      </div>

      {known && (
        <div className="mt-4">
          {long && (
            <Segmented label="Choose" value={mode} onChange={pickMode} className="mb-3"
              options={[{ id: "cover", label: "Cover" }, { id: "trailer", label: "Trailer" }]} />
          )}
          <div ref={strip} role="slider" tabIndex={busy ? -1 : 0}
            aria-label={trailerMode ? "Trailer" : "Cover"} aria-valuemin={0}
            aria-valuemax={Math.round(trailerMode ? Math.max(0, duration - TRAILER_SECONDS) : duration)}
            aria-valuenow={Math.round(trailerMode ? trailer : cover)}
            aria-valuetext={trailerMode
              ? `Trailer from ${formatDuration(trailer)} to ${formatDuration(Math.min(duration, trailer + TRAILER_SECONDS))}`
              : `Cover at ${formatDuration(cover)}`}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onKeyDown={onKeyDown}
            className="relative h-16 cursor-pointer touch-none select-none rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface">
            <div className="absolute inset-0 flex overflow-hidden rounded-control bg-surface-3">
              {Array.from({ length: FRAMES }, (_, i) => (
                frames[i]
                  ? <img key={i} src={frames[i]} alt="" draggable={false} className="h-full min-w-0 flex-1 object-cover" />
                  : <span key={i} className="h-full min-w-0 flex-1 animate-pulse border-r border-black/20 bg-surface-3" />
              ))}
            </div>
            {trailerMode ? (
              <>
                <span aria-hidden="true" className="absolute inset-y-0 left-0 rounded-l-control bg-black/60" style={{ width: `${windowLeft}%` }} />
                <span aria-hidden="true" className="absolute inset-y-0 right-0 rounded-r-control bg-black/60" style={{ width: `${Math.max(0, 100 - windowLeft - windowWidth)}%` }} />
                <span aria-hidden="true" className="absolute -inset-y-1 rounded-[10px] border-[3px] border-white shadow-[0_0_0_1px_rgb(0_0_0/0.4)]"
                  style={{ left: `${windowLeft}%`, width: `${windowWidth}%` }} />
              </>
            ) : (
              <span aria-hidden="true" className="absolute -inset-y-1.5 overflow-hidden rounded-[10px] border-[3px] border-white bg-black shadow-overlay"
                style={{ left: `${coverLeft}%`, width: `${100 / FRAMES}%` }}>
                {backdrop && <img src={backdrop} alt="" className="h-full w-full object-cover" />}
              </span>
            )}
          </div>
          <p className="mt-2.5 text-caption text-fg-subtle">
            {trailerMode
              ? `These ${TRAILER_SECONDS} seconds play in Flicks (${formatDuration(trailer)} to ${formatDuration(Math.min(duration, trailer + TRAILER_SECONDS))}). Tapping through opens all ${spokenDuration(duration)}.`
              : "Drag to choose the cover, the frame people see before it plays."}
          </p>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="mr-auto text-caption text-fg-subtle tabular">
          {[info.width && info.height ? `${info.width}×${info.height}` : "", `${(file.size / 1048576).toFixed(1)} MB`].filter(Boolean).join(" · ")}
        </span>
        <Button size="sm" variant="ghost" icon={RefreshCw} disabled={busy} onClick={onReplace}>Replace</Button>
        <Button size="sm" variant="ghost" icon={Trash2} disabled={busy} onClick={onRemove}>Remove</Button>
      </div>
    </div>
  );
}
