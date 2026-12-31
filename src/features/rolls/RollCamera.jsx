import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, CameraOff, SwitchCamera, Volume2, VolumeX, X, Zap, ZapOff } from "lucide-react";
import { useCamera } from "@/lib/hooks/useCamera";
import { BLACK, holdBackground, waitForLight, waitForPicture } from "@/lib/camera/flashSync";
import { centreCrop, LONG_SIDE } from "@/lib/camera/frame";
import { stampText, STAMP_COLOR } from "@/lib/camera/stamp";
import { askCamera, canFlash, fitStill, takeStill } from "@/lib/camera/still";
import { encode, warmUpEncoder } from "@/lib/encode";
import { inAppBrowser, isIOS, ownBrowser } from "@/lib/install";
import { within } from "@/lib/within";
import SevenSeg from "./SevenSeg";
import { SHOTS_PER_PERSON, developLabel, takeShot, tsMillis } from "@/data";
import { holdReload } from "@/app/reload";
import { shutterBuzz, shutterClick, startWhirr, wakeShutter } from "@/lib/camera/shutter";
import { useBackToClose } from "@/lib/hooks/useBackToClose";
import { useFocusTrap } from "@/lib/hooks/useFocusTrap";
import Button from "@/components/ui/Button";
import CopyLinkButton from "@/components/ui/CopyLinkButton";
import { Spinner } from "@/components/ui/States";
import { useToast } from "@/components/ui/toast-context";

// 4:3, like a compact: upright, or sideways when the phone is turned.
const PORTRAIT = 3 / 4;
const LANDSCAPE = 4 / 3;

/**
 * How far the screen has turned sideways (90 or 270 degrees, else 0), with
 * the window's size. The camera turns itself back by that much, so its
 * buttons stay where they were however the phone is held (a selfie grip
 * often tips it sideways), as a phone's own camera does.
 */
function useTurn() {
  const read = () => {
    if (typeof window === "undefined") return { turn: 0, w: 0, h: 0 };
    const w = window.innerWidth;
    const h = window.innerHeight;
    const angle = (((window.screen?.orientation?.angle ?? window.orientation ?? 0) % 360) + 360) % 360;
    return { turn: w > h && (angle === 90 || angle === 270) ? angle : 0, w, h };
  };
  const [state, setState] = useState(read);
  useEffect(() => {
    // Phones report a turn in pieces: the angle and the window's size can
    // change a moment apart, in either order, and the last event can come
    // before both have. So it's read again once things have settled, or the
    // camera could stay laid out for the way the phone was held before.
    const timers = [];
    const on = () => {
      setState(read());
      timers.forEach(clearTimeout);
      timers.length = 0;
      timers.push(setTimeout(() => setState(read()), 150), setTimeout(() => setState(read()), 600));
    };
    window.addEventListener("resize", on);
    window.addEventListener("orientationchange", on);
    window.screen?.orientation?.addEventListener?.("change", on);
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener("resize", on);
      window.removeEventListener("orientationchange", on);
      window.screen?.orientation?.removeEventListener?.("change", on);
    };
  }, []);
  // Only a real change re-lays the camera out.
  return useMemo(() => state, [state.turn, state.w, state.h]); // eslint-disable-line react-hooks/exhaustive-deps
}
// The whole sensor, 4:3 as a photo is, rather than the wide strip video uses.
// An iPhone takes its photos at the size its video is open at, so that's a
// photo's. Android takes them at their own size, so the viewfinder needs less,
// and a phone without much memory less again.
const SIZE = {
  ...(isIOS() ? { width: { ideal: 4032 }, height: { ideal: 3024 } }
    : (navigator.deviceMemory || 8) <= 4 ? { width: { ideal: 2048 }, height: { ideal: 1536 } }
    : { width: { ideal: 3264 }, height: { ideal: 2448 } }),
  frameRate: { ideal: 30 },
};
// Zoom like a compact's: up to 3x, driven by a slow motor (the whole range
// in about 3.6 seconds) that spins up, and on letting go coasts a little and
// eases to a stop, cropping the frame the way digicam zoom did. Its sound
// follows the same speed, frame by frame.
const MAX_ZOOM = 3;
const ZOOM_SPEED = 0.55; // x per second, at full speed
const SPIN_UP_MS = 300;
const EASE = 0.06; // within this much of where it's going, it slows
const COAST = 0.04; // how far it runs on after letting go
const FRAME_QUALITY = 0.95;
const CLICK_AFTER_MS = 700; // how soon after a press the click it makes can come
const FACING_KEY = "mesh:camera-facing";
const FLASH_KEY = "mesh:roll-flash";
const SOUND_KEY = "mesh:roll-sound";
// The bars above and below the viewfinder are as wide as it is, but never too
// narrow for their buttons: on a short screen the viewfinder is slim.
const BAR = "w-full max-w-[min(100cqw,max(360px,calc((100cqh-190px)*0.75)))]";
// Nothing here zooms, scrolls or selects text under a firm press.
const PRESSABLE = { containerType: "size", touchAction: "none", WebkitTouchCallout: "none" };
const read = (k, fallback) => { try { return localStorage.getItem(k) || fallback; } catch { return fallback; } };
// Said once a visit: that this phone won't keep photos once Mesh is closed, and
// that the sound an iPhone makes isn't ours to turn off.
let toldNotKept = false;
let toldSound = false;
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };

/**
 * The roll camera: a mid-2000s digicam screen. No preview after a shot, like
 * a disposable: each one is kept on the phone, then developed, checked and
 * saved in the background (data/rollShots.js), and everyone sees them when
 * the roll develops. `used` is how many of their 27 they've taken.
 */
export default function RollCamera({ roll, used, onClose }) {
  const toast = useToast();
  const [facing, setFacing] = useState(() => read(FACING_KEY, "environment"));
  const [flash, setFlash] = useState(() => read(FLASH_KEY, "on") === "on");
  const [sound, setSound] = useState(() => read(SOUND_KEY, "on") === "on");
  const [blink, setBlink] = useState(false); // the screen lighting a selfie
  const [shot, setShot] = useState(0); // shots this visit; each one replays the shutter
  const [kept, setKept] = useState(0); // of those, how many are safely on the phone: TAKEN
  const [busy, setBusy] = useState(false); // the phone's taking one
  const busyRef = useRef(false);
  const flying = useRef(0); // shots taken but not counted in `used` yet
  const shutterRef = useRef(null);
  const pressedAt = useRef(-Infinity); // when the shutter was last touched
  const trap = useFocusTrap();
  useBackToClose(onClose);
  // Mesh doesn't reload itself into a new version with the camera open.
  useEffect(() => holdReload(), []);
  // Ready for the first shot.
  useEffect(() => {
    warmUpEncoder();
    import("@/lib/camera/develop").then((m) => m.warmUpDeveloper()).catch(() => {});
  }, []);
  const left = Math.max(0, SHOTS_PER_PERSON - used);
  const mirrored = facing === "user";
  const [otherApp] = useState(inAppBrowser);
  const { turn, w: screenW, h: screenH } = useTurn();

  const { videoRef, streamRef, status, problem, cameras, retry, frameReady } = useCamera({ facing, size: SIZE });
  useEffect(() => {
    if (status !== "live") return;
    shutterRef.current?.focus();
    askCamera(streamRef.current?.getVideoTracks()[0]); // so the first shot doesn't wait to find out
  }, [status, streamRef]);

  // The zoom. It moves every frame, so it paints the viewfinder and the zoom
  // bar directly rather than through React; the motor runs toward a target
  // (the rocker's end while held, or wherever a pinch points) at one speed.
  const zoomRef = useRef(1);
  const targetRef = useRef(1);
  const motorRef = useRef(null); // { raf, sound, dir, released } while it runs
  const fillRef = useRef(null);
  const readoutRef = useRef(null);
  const hideRef = useRef(0);
  const pinchRef = useRef({ points: new Map(), from: 0, at: 1 });
  const [zooming, setZooming] = useState(false); // the zoom bar shows
  const paintZoom = useCallback((z) => {
    const scale = `scale(${mirrored ? -z : z}, ${z})`;
    // Turned, the picture turns the other way inside the turned-back screen,
    // so it stays upright to the world.
    if (videoRef.current) videoRef.current.style.transform = turn ? `translate(-50%, -50%) rotate(${turn}deg) ${scale}` : scale;
    if (fillRef.current) fillRef.current.style.width = `${((z - 1) / (MAX_ZOOM - 1)) * 100}%`;
    if (readoutRef.current) readoutRef.current.textContent = `x${z.toFixed(1)}`;
  }, [videoRef, mirrored, turn]);
  const stopMotor = useCallback(() => {
    const m = motorRef.current;
    if (!m) return;
    cancelAnimationFrame(m.raf);
    m.sound.stop();
    motorRef.current = null;
    clearTimeout(hideRef.current);
    hideRef.current = setTimeout(() => setZooming(false), 1500);
  }, []);
  const runMotor = () => {
    const gap0 = targetRef.current - zoomRef.current;
    if (motorRef.current || Math.abs(gap0) < 0.005) return;
    clearTimeout(hideRef.current);
    setZooming(true);
    const began = performance.now();
    let last = began;
    const step = (now) => {
      const m = motorRef.current;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const gap = targetRef.current - zoomRef.current;
      // How fast it's going (0 to 1): spinning up at the start, easing off
      // as it nears where it's going. The sound follows the same number.
      const pace = Math.min(1, (now - began) / SPIN_UP_MS) * Math.min(1, Math.abs(gap) / EASE);
      const z = zoomRef.current + Math.sign(gap) * Math.min(Math.abs(gap), ZOOM_SPEED * pace * dt);
      zoomRef.current = z;
      paintZoom(z);
      m.sound.speed(pace);
      if (gap) m.dir = Math.sign(gap);
      if (Math.abs(targetRef.current - z) < 0.004) { stopMotor(); return; }
      m.raf = requestAnimationFrame(step);
    };
    motorRef.current = {
      raf: requestAnimationFrame(step),
      sound: sound ? startWhirr({ out: gap0 < 0 }) : { speed() {}, stop() {} },
      dir: Math.sign(gap0),
      released: false,
    };
  };
  // A new camera starts wide, like switching a compact on.
  useEffect(() => {
    zoomRef.current = 1;
    targetRef.current = 1;
  }, [facing]);
  // Painted once the screen (and its zoom bar) is up, and after a flip.
  useEffect(() => { paintZoom(zoomRef.current); }, [status, facing, paintZoom]);
  useEffect(() => () => { stopMotor(); clearTimeout(hideRef.current); }, [stopMotor]);

  // The rocker: hold T to zoom in, W to zoom out; let go and it stops.
  const zoomTo = (dir) => {
    if (status !== "live") return;
    if (sound) wakeShutter(); // sound can only start inside a tap
    targetRef.current = dir > 0 ? MAX_ZOOM : 1;
    if (motorRef.current) motorRef.current.released = false;
    runMotor();
  };
  // Letting go: the lens runs on a touch and eases to a stop, once per press.
  const zoomStop = () => {
    const m = motorRef.current;
    if (!m) { targetRef.current = zoomRef.current; return; }
    if (m.released) return;
    m.released = true;
    targetRef.current = Math.min(MAX_ZOOM, Math.max(1, zoomRef.current + m.dir * COAST));
  };
  const rocker = (dir) => ({
    onPointerDown: (e) => {
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* without it, sliding off the button stops it */ }
      zoomTo(dir);
    },
    onPointerUp: zoomStop,
    onPointerLeave: zoomStop,
    onPointerCancel: zoomStop,
    onLostPointerCapture: zoomStop,
    onKeyDown: (e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); zoomTo(dir); } },
    onKeyUp: (e) => { if (e.key === "Enter" || e.key === " ") zoomStop(); },
    onContextMenu: (e) => e.preventDefault(),
    style: { touchAction: "none", WebkitTouchCallout: "none" },
  });
  // Pinching points the motor; it follows at its own pace.
  const pinch = {
    onPointerDown: (e) => {
      const p = pinchRef.current;
      p.points.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (p.points.size === 2) {
        const [a, b] = [...p.points.values()];
        p.from = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        p.at = targetRef.current;
        if (sound) wakeShutter();
      }
    },
    onPointerMove: (e) => {
      const p = pinchRef.current;
      if (!p.points.has(e.pointerId)) return;
      p.points.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (p.points.size !== 2 || status !== "live") return;
      const [a, b] = [...p.points.values()];
      targetRef.current = Math.min(MAX_ZOOM, Math.max(1, p.at * (Math.hypot(a.x - b.x, a.y - b.y) / p.from)));
      runMotor();
    },
    onPointerUp: (e) => pinchRef.current.points.delete(e.pointerId),
    onPointerCancel: (e) => pinchRef.current.points.delete(e.pointerId),
  };
  // Keyboard: hold + or - (the same as T and W).
  const onKey = {
    onKeyDown: (e) => {
      if (e.repeat || e.target.closest?.("input, textarea")) return;
      if (e.key === "+" || e.key === "=") zoomTo(1);
      else if (e.key === "-") zoomTo(-1);
    },
    onKeyUp: (e) => { if (["+", "=", "-"].includes(e.key)) zoomStop(); },
  };

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const flip = () => {
    const next = facing === "user" ? "environment" : "user";
    write(FACING_KEY, next);
    setFacing(next);
  };
  const toggleFlash = () => { write(FLASH_KEY, flash ? "off" : "on"); setFlash(!flash); };
  const toggleSound = () => { write(SOUND_KEY, sound ? "off" : "on"); setSound(!sound); };

  // The back camera's torch where the browser allows it; the screen lights a
  // selfie. applyConstraints replaces everything the camera was opened with,
  // so the size asked for goes along too: without it, some phones drop to
  // their smallest picture after the first flash, and the viewfinder changes
  // shape and every later shot comes out soft.
  const torch = async (on) => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track?.getCapabilities?.().torch) return false;
    const { advanced: _old, ...kept } = track.getConstraints?.() || {};
    const set = (torch) => track.applyConstraints({ ...kept, advanced: [{ torch }] });
    try {
      await within(1500, set(on));
      return true;
    } catch {
      if (on) set(false).catch(() => {}); // in case it's only slow
      return false;
    }
  };
  // How bright the picture is right now (0 to 255): the average of a tiny
  // copy of the frame, for timing a shot to its flash (lib/camera/flashSync.ts).
  const probeRef = useRef(null);
  const brightness = () => {
    const el = videoRef.current;
    if (!el?.videoWidth) return 0;
    const probe = (probeRef.current ||= Object.assign(document.createElement("canvas"), { width: 32, height: 24 }));
    const g = probe.getContext("2d", { willReadFrequently: true });
    g.drawImage(el, 0, 0, 32, 24);
    const d = g.getImageData(0, 0, 32, 24).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    return sum / (d.length / 4);
  };
  // The next frame from the camera, or a moment, if none comes.
  const nextFrame = () => new Promise((resolve) => {
    const el = videoRef.current;
    const done = () => { clearTimeout(timer); resolve(); };
    const timer = setTimeout(done, 120);
    if (el?.requestVideoFrameCallback) el.requestVideoFrameCallback(done);
  });

  // What the viewfinder shows, as a canvas: the 4:3 middle, narrowed by the
  // zoom, and no bigger than a photo's developed at. Turned sideways, the frames
  // arrive the right way up for the world, so what it shows (and the shot) is a
  // sideways 4:3. `share` is how much of the video's long side it covers.
  const grab = (el) => {
    const whole = centreCrop(el.videoWidth, el.videoHeight, turn ? LANDSCAPE : PORTRAIT);
    const z = zoomRef.current;
    const w = Math.round(whole.w / z);
    const h = Math.round(whole.h / z);
    const size = Math.min(1, LONG_SIDE / Math.max(w, h));
    const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(w * size), height: Math.round(h * size) });
    const g = canvas.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(el, Math.round(whole.x + (whole.w - w) / 2), Math.round(whole.y + (whole.h - h) / 2), w, h, 0, 0, canvas.width, canvas.height);
    return { canvas, share: Math.max(w, h) / Math.max(el.videoWidth, el.videoHeight) };
  };

  // `itsOwn` is when the phone makes a sound itself, as an iPhone does for a photo.
  const theClick = (itsOwn = false) => {
    if (sound && !itsOwn) shutterClick();
    setShot((n) => n + 1);
  };

  // A shot's only taken once it's safely kept, and saves by itself from there.
  const keep = async (canvas, lit) => {
    const jpeg = await encode(canvas, "image/jpeg", FRAME_QUALITY);
    canvas.width = canvas.height = 0;
    if (!(await takeShot(roll, await jpeg.arrayBuffer(), { flash: lit, mirrored })) && !toldNotKept) {
      toldNotKept = true;
      toast({ tone: "info", title: "Keep Mesh open until your shots save", body: "This phone won't keep them if you close it." });
    }
    setKept((n) => n + 1);
  };

  const shoot = async () => {
    if (status !== "live" || left - flying.current <= 0) return;
    const el = videoRef.current;
    const track = streamRef.current?.getVideoTracks()[0];
    if (!isIOS()) shutterBuzz();
    if (sound) wakeShutter();
    // The phone's still taking the last one, which can be a second or two with
    // its flash. This one's what is in the viewfinder now, so no press is missed.
    if (busyRef.current) {
      if (!el?.videoWidth || brightness() < BLACK) return;
      flying.current += 1;
      try {
        const { canvas } = grab(el);
        theClick();
        await keep(canvas, flash);
      } catch (err) {
        console.warn("Couldn't take a quick shot.", err);
      } finally {
        flying.current -= 1;
      }
      return;
    }

    const ready = frameReady();
    const front = mirrored;
    let torched = false;
    // Earlier shots being developed and checked wait until this one's taken.
    const resume = holdBackground();
    let using = true;
    // Lets the camera go for the next shot, which may start before this one's kept.
    const free = () => {
      if (!using) return;
      using = false;
      if (torched) torch(false);
      setBlink(false);
      resume();
      busyRef.current = false;
      setBusy(false);
    };
    busyRef.current = true;
    setBusy(true);
    flying.current += 1;
    let view = null;
    const look = () => { if (view) view.canvas.width = view.canvas.height = 0; view = grab(el); };
    try {
      if (!(await ready) || !el?.videoWidth) {
        toast({ tone: "error", title: "The camera isn't showing a picture yet", body: "Try again, or close the camera and open it again. No shot was used." });
        return;
      }
      const wait = { read: brightness, next: nextFrame };
      const itsOwn = isIOS() && Boolean(await askCamera(track));
      let blob = null;
      let dark = false;
      // What lit it. With the flash on, that's the phone's own if it can be fired
      // from here, or its torch. Failing those, or for a selfie, whose light is
      // the screen going white, a flash's light is worked out as it develops.
      let lit = flash;
      if (flash && !front) {
        if (await canFlash(track)) {
          dark = brightness() < BLACK;
          look();
          blob = await takeStill(track, { flash: true });
        }
        if (!blob) {
          const before = brightness();
          torched = await torch(true);
          if (torched) await waitForLight({ before, ...wait, maxMs: 1000 });
        }
        if (blob || torched) lit = "real";
      } else if (flash) {
        const before = brightness();
        setBlink(true);
        await waitForLight({ before, ...wait, maxMs: 700 });
      }
      if (blob) theClick(itsOwn); // as it fires, not before, or people move
      else {
        // A black picture (the camera only just back, or nothing to see) gets a
        // moment to come through, and isn't taken if it doesn't.
        if (await waitForPicture({ ...wait, maxMs: 500 }) < BLACK) {
          toast({ tone: "error", title: "Too dark to see anything", body: flash ? "Try somewhere with a little light. No shot was used." : "Turn the flash on, or find some light. No shot was used." });
          return;
        }
        look();
        theClick(itsOwn && !torched);
        if (!torched) blob = await takeStill(track);
      }
      free();
      if (blob && !sound && itsOwn && !toldSound) {
        toldSound = true;
        toast({ tone: "info", title: "That sound is your iPhone's", body: "It makes it for every photo. Your phone's silent switch turns it off." });
      }
      // The phone's photo, cut to what the viewfinder showed. The frame from the
      // viewfinder does if it's no better, or there's no telling which way up it goes.
      const fired = lit === "real";
      const photo = blob && await fitStill(blob, view.canvas, view.share, { held: turn, front, sure: !fired });
      if (photo && (fired || photo.width >= view.canvas.width * 0.8)) await keep(photo, lit);
      else if (dark) toast({ tone: "error", title: "Too dark to see anything", body: "Get closer, or find some light. No shot was used." });
      else await keep(view.canvas, blob && fired ? true : lit); // (without the flash's light in it)
    } catch (err) {
      console.warn("Couldn't take a shot.", err);
      toast({ tone: "error", title: "Couldn't take that shot", body: "No shot was used." });
    } finally {
      free();
      flying.current -= 1;
      if (view) view.canvas.width = view.canvas.height = 0;
    }
  };

  // A photo's taken as the finger goes down, like a real shutter. Phones
  // don't count a press as a click if it's held for half a second, slides a
  // little, or comes with another finger on the screen, so waiting for the
  // click would miss those. The click is still needed for what browsers only
  // allow in one: sound, an iPhone's buzz, and playing a stalled preview. One
  // with no press before it, from a keyboard or screen reader, takes a photo.
  const shutter = {
    onPointerDown: (e) => {
      if (e.button) return;
      pressedAt.current = e.timeStamp;
      shoot();
    },
    onPointerUp: (e) => { pressedAt.current = e.timeStamp; },
    onClick: (e) => {
      if (isIOS()) shutterBuzz();
      if (sound) wakeShutter();
      if (e.timeStamp - pressedAt.current > CLICK_AFTER_MS) shoot();
      else if (videoRef.current?.paused) videoRef.current.play().catch(() => {});
    },
    onContextMenu: (e) => e.preventDefault(),
  };

  const today = stampText(new Date());

  // The pieces of the camera screen.
  const closeButton = (
    <button type="button" onClick={onClose} aria-label="Close the camera" className="press flex h-11 w-11 items-center justify-center rounded-full">
      <X size={24} aria-hidden="true" />
    </button>
  );
  const soundAndFlash = (
    <>
      <button type="button" onClick={toggleSound} aria-pressed={sound} aria-label={sound ? "Shutter sound on" : "Shutter sound off"}
        className={`press flex h-11 w-11 items-center justify-center rounded-full ${sound ? "text-white" : "text-white/70"}`}>
        {sound ? <Volume2 size={22} aria-hidden="true" /> : <VolumeX size={22} aria-hidden="true" />}
      </button>
      <button type="button" onClick={toggleFlash} aria-pressed={flash} aria-label={flash ? "Flash on" : "Flash off"}
        className={`press flex h-11 w-11 items-center justify-center rounded-full ${flash ? "text-[#ffd34d]" : "text-white/70"}`}>
        {flash ? <Zap size={22} fill="currentColor" aria-hidden="true" /> : <ZapOff size={22} aria-hidden="true" />}
      </button>
    </>
  );
  const rockerControl = (
    <div role="group" aria-label="Zoom (hold)" className="flex h-11 w-[104px] select-none overflow-hidden rounded-full bg-white/15 font-mono text-[15px] font-bold">
      <button type="button" {...rocker(-1)} disabled={status !== "live"} aria-label="Zoom out (hold)"
        className="flex-1 active:bg-white/20 disabled:opacity-40">W</button>
      <span className="my-2.5 w-px bg-white/30" aria-hidden="true" />
      <button type="button" {...rocker(1)} disabled={status !== "live"} aria-label="Zoom in (hold)"
        className="flex-1 active:bg-white/20 disabled:opacity-40">T</button>
    </div>
  );
  const shutterButton = (
    <button ref={shutterRef} type="button" {...shutter} disabled={status !== "live" || left <= 0}
      aria-label={left > 0 ? `Take a photo, ${left} left` : "No shots left"} aria-busy={busy || undefined}
      className="press relative h-[76px] w-[76px] justify-self-center rounded-full border-[5px] border-white disabled:opacity-40">
      <span className={`absolute inset-[5px] rounded-full bg-white transition-transform ${busy ? "scale-90" : ""}`} aria-hidden="true" />
    </button>
  );
  const flipButton = cameras > 1 ? (
    <button type="button" onClick={flip} aria-label={`Switch to the ${facing === "user" ? "back" : "front"} camera`}
      className="press flex h-12 w-12 items-center justify-center justify-self-end rounded-full bg-white/15">
      <SwitchCamera size={22} aria-hidden="true" />
    </button>
  ) : null;
  const viewfinder = (
    <div {...pinch} style={{ touchAction: "none", containerType: "size" }}
      className="relative mt-2 aspect-[3/4] w-full max-w-[min(100cqw,calc((100cqh-190px)*0.75))] overflow-hidden bg-black sm:rounded-[14px]">
    {/* Never hidden: iPhones may not play a hidden video, which then stays black.
        Its scale (zoom, and the mirror for a selfie) is set by paintZoom. */}
    <video ref={videoRef} autoPlay muted playsInline aria-hidden="true" style={turn ? { width: "100cqh", height: "100cqw" } : undefined}
      className={`object-cover ${turn ? "absolute left-1/2 top-1/2 max-w-none" : "h-full w-full"} ${
        roll.film === "mono" ? "[filter:grayscale(1)_contrast(1.1)]" : "[filter:contrast(1.08)_saturate(1.1)]"}`} />
    {status === "starting" && <span className="absolute inset-0 flex items-center justify-center" role="status" aria-label="Opening the camera"><Spinner /></span>}
    {(status === "denied" || status === "unavailable") && (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-8 text-center">
        <CameraOff size={32} aria-hidden="true" className="text-white/70" />
        <p className="text-title-3">{otherApp ? "The camera won't open in here" : status === "denied" ? "Camera access is off" : "No camera here"}</p>
        <p className="max-w-xs text-callout text-white/70">
          {otherApp
            ? `You're inside another app. Copy the link and open it in ${ownBrowser()}.`
            : status === "denied"
            ? "Rolls only use the camera, so allow camera access for Mesh in your browser's settings, then try again."
            : "Rolls only take photos with the camera, and this device or browser can't open one."}
        </p>
        {problem && <p className="text-caption text-white/50">Code: {problem}</p>}
        {otherApp && <CopyLinkButton variant="primary" />}
        <Button onClick={retry}>Try again</Button>
      </div>
    )}

    {status === "live" && (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 font-mono text-[13px] font-semibold tracking-wide text-white [text-shadow:0_1px_2px_rgba(0,0,0,.6)]">
        <span className="absolute left-3 top-3 flex items-center gap-2">
          <span className="rounded-[3px] border border-white/80 px-1 text-[11px] leading-4">AUTO</span>
          {flash ? <Zap size={14} fill="currentColor" /> : <ZapOff size={14} />}
        </span>
        {/* The zoom bar, while zooming and for a moment after. */}
        <span className={`absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-1.5 text-[11px] transition-opacity duration-300 ${zooming ? "opacity-100" : "opacity-0"}`}>
          W
          <span className="flex h-2.5 w-24 rounded-[2px] border border-white/90 p-px">
            <span ref={fillRef} className="block h-full bg-white/90" style={{ width: "0%" }} />
          </span>
          T
          <span ref={readoutRef} className="ml-1 w-9 text-[12px]" />
        </span>
        <span className="absolute right-3 top-3 flex items-center gap-1.5">
          <span className="text-[11px]">4:3</span>
          <span className="relative flex h-3 w-6 items-center rounded-[2px] border border-white/90 p-[1.5px] after:absolute after:-right-[3px] after:h-1.5 after:w-[2px] after:bg-white/90">
            <span className="h-full w-3/4 bg-white/90" />
          </span>
        </span>
        {/* Focus brackets: green for a moment as each shot is taken. */}
        <span key={shot} className={`absolute left-1/2 top-1/2 h-16 w-20 -translate-x-1/2 -translate-y-1/2 ${shot ? "af-lock" : ""}`}>
          {["left-0 top-0 border-l-2 border-t-2", "right-0 top-0 border-r-2 border-t-2", "left-0 bottom-0 border-l-2 border-b-2", "right-0 bottom-0 border-r-2 border-b-2"]
            .map((c) => <span key={c} className={`absolute h-3 w-3 border-white/90 ${c}`} />)}
        </span>
        {kept > 0 && (
          <span key={`taken-${kept}`} className="osd-taken absolute left-1/2 top-[calc(50%+3rem)] flex -translate-x-1/2 items-center gap-1 rounded-[3px] bg-black/45 px-2 py-0.5 text-[12px]">
            <Check size={14} strokeWidth={3} className="text-[#4ade80]" />TAKEN
          </span>
        )}
        <span className="absolute bottom-3 left-3 flex items-baseline gap-1">
          <span key={`left-${kept}`} className={`inline-block origin-bottom-left ${kept ? "anim-heart" : ""}`}>
            <SevenSeg text={String(left).padStart(2, "0")} height={22} color="#ffffff" />
          </span>
          <span className="text-[11px] text-white/80">left</span>
        </span>
        <span className="absolute bottom-3 right-3"><SevenSeg text={today} height={14} color={STAMP_COLOR} glow /></span>
      </div>
    )}

    {shot > 0 && (
      <span key={shot} aria-hidden="true">
        <span className="shutter-top pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-black" />
        <span className="shutter-bottom pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-black" />
      </span>
    )}
    {left === 0 && status === "live" && (
      <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/70 px-8 text-center">
        <p className="font-display text-title-1">That's your 27</p>
        <p className="mt-2 text-callout text-white/75">Everyone sees them when it develops {developLabel(tsMillis(roll.developAt))}.</p>
      </div>
    )}
      </div>
  );

  return createPortal(
    <div ref={trap} role="dialog" aria-modal="true" aria-label={`Roll camera: ${roll.title}`} data-messages="top" {...onKey}
      style={turn ? {
        ...PRESSABLE, left: "50%", top: "50%", width: `${screenH}px`, height: `${screenW}px`,
        transform: `translate(-50%, -50%) rotate(${-turn}deg)`,
        paddingTop: "max(env(safe-area-inset-left), env(safe-area-inset-right))",
        paddingBottom: "max(env(safe-area-inset-left), env(safe-area-inset-right))",
      } : PRESSABLE}
      className={`fixed z-[55] flex select-none flex-col items-center justify-center bg-[#0b0b0d] text-white anim-fade ${turn ? "" : "inset-0"}`}>
      <div className={`flex items-center justify-between px-3 pt-safe ${BAR}`}>
        {closeButton}
        <div className="min-w-0 flex-1 px-2 text-center">
          <p className="truncate text-callout font-semibold">{roll.title}</p>
          <p className="truncate text-caption text-white/60">Develops {developLabel(tsMillis(roll.developAt))}</p>
        </div>
        <div className="flex">{soundAndFlash}</div>
      </div>
      {viewfinder}
      <div className={`grid grid-cols-[1fr_auto_1fr] items-center px-6 pb-safe pt-5 ${BAR}`}>
        {rockerControl}
        {shutterButton}
        {flipButton || <span />}
      </div>
      <p className="sr-only" aria-live="polite">{kept > 0 ? "Photo taken. " : ""}{left} shots left</p>
      {/* A selfie's flash: the whole screen, white, for as much light on faces as it can give. */}
      {blink && <span className="pointer-events-none fixed inset-0 z-[60] bg-white" aria-hidden="true" />}
    </div>,
    document.body,
  );
}
