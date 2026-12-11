import { useCallback, useEffect, useRef, useState } from "react";
import { cameraSupported, openStream } from "@/lib/camera/cameras";
import { within } from "@/lib/within";

/**
 * A live camera for a viewfinder <video> (`videoRef`), made to hold up on
 * iPhones, M.A.T.H especially:
 * - if asking for the camera with the microphone fails (refused, or busy),
 *   it asks for the camera alone, so photos (and silent video) still work;
 * - if the phone ends the camera (another app took it, or Mesh went to the
 *   background), it starts again when Mesh is back on screen;
 * - `frameReady()`, called first thing in a shutter tap, restarts a stalled
 *   preview and waits briefly for a picture, so a shot is never taken from an
 *   empty frame;
 * - a picture that stops moving while Mesh is on screen (the phone paused
 *   the camera, or it froze) is played again, and if that doesn't bring it
 *   back, the camera is opened again (see the watchdog below).
 * `problem` is the browser's error name, shown as a code when it fails.
 * `size` is compared by value.
 */
export function useCamera({ facing, audio = false, size = null, active = true }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const [cameras, setCameras] = useState(0);
  const sizeKey = JSON.stringify(size);
  // Each opening is keyed, so a new one (flip, retry) reads "starting" until it answers.
  const key = `${facing}|${audio}|${sizeKey}|${attempt}`;
  const [result, setResult] = useState({ key: "", status: "", problem: "", hasAudio: false });
  const status = !cameraSupported() ? "unavailable" : result.key === key ? result.status : "starting"; // starting | live | denied | unavailable

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (!active || !cameraSupported()) return undefined;
    let alive = true;
    const wanted = JSON.parse(sizeKey) || undefined;
    openStream(facing, audio, wanted)
      .catch((err) => {
        if (!audio) throw err;
        return openStream(facing, false, wanted);
      })
      .then(async (stream) => {
        if (!alive) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        stream.getVideoTracks()[0]?.addEventListener("ended", () => {
          if (alive && document.visibilityState === "visible") retry();
        });
        const el = videoRef.current;
        // play() waits for a first frame. A camera that sends none mustn't
        // leave "Opening the camera" up for good: after two seconds it counts
        // as open, and the watchdog below takes it from there.
        if (el) {
          el.srcObject = stream;
          await Promise.race([el.play().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 2000))]);
        }
        if (!alive) return;
        setResult({ key, status: "live", problem: "", hasAudio: stream.getAudioTracks().length > 0 });
        const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        if (alive) setCameras(devices.filter((d) => d.kind === "videoinput").length);
      })
      .catch((err) => {
        if (!alive) return;
        const denied = err?.name === "NotAllowedError" || err?.name === "SecurityError";
        setResult({ key, status: denied ? "denied" : "unavailable", problem: err?.name || "Error", hasAudio: false });
      });
    return () => { alive = false; stop(); };
  }, [key, facing, audio, sizeKey, active, stop, retry]);

  // Back on screen: start again if the phone ended the camera, else carry on playing.
  useEffect(() => {
    if (!active) return undefined;
    const onShow = () => {
      if (document.visibilityState !== "visible" || !streamRef.current) return;
      if (streamRef.current.getVideoTracks().some((t) => t.readyState === "ended")) retry();
      else videoRef.current?.play().catch(() => {});
    };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [active, retry]);

  // The watchdog. A live camera sends new frames all the time, even of a
  // still scene, so no new frame for a few seconds means the picture has
  // stuck: first it's played again, then the camera is reopened. Reopening
  // happens at most three times a minute, so a camera that's really gone
  // can't loop; the shutter's frameReady check still covers that case.
  const restarts = useRef([]);
  useEffect(() => {
    const el = videoRef.current;
    if (!active || status !== "live" || !el) return undefined;
    let last = performance.now();
    let seenTime = el.currentTime;
    let handle = 0;
    const watchFrames = typeof el.requestVideoFrameCallback === "function";
    const onFrame = () => { last = performance.now(); handle = el.requestVideoFrameCallback(onFrame); };
    if (watchFrames) handle = el.requestVideoFrameCallback(onFrame);
    const timer = setInterval(() => {
      const now = performance.now();
      // Hidden, nothing is drawn: the clock starts again on coming back.
      if (document.visibilityState !== "visible") { last = now; return; }
      if (!watchFrames && el.currentTime !== seenTime) { seenTime = el.currentTime; last = now; }
      const stuck = now - last;
      if (stuck > 2500) el.play().catch(() => {});
      if (stuck > 6000) {
        restarts.current = restarts.current.filter((t) => now - t < 60000);
        if (restarts.current.length < 3) {
          restarts.current.push(now);
          last = now;
          retry();
        }
      }
    }, 1000);
    return () => {
      clearInterval(timer);
      if (handle) el.cancelVideoFrameCallback?.(handle);
    };
  }, [active, status, key, retry]);

  const frameReady = useCallback(async () => {
    const el = videoRef.current;
    if (!el) return false;
    // Playing waits for a picture, so for ever if there isn't one.
    if (el.paused) await within(1500, el.play()).catch(() => {});
    if (el.videoWidth && el.readyState >= 2) return true;
    await new Promise((resolve) => {
      const done = () => { el.removeEventListener("loadeddata", done); resolve(); };
      el.addEventListener("loadeddata", done);
      setTimeout(done, 1500);
    });
    return el.videoWidth > 0 && el.readyState >= 2;
  }, []);

  const problem = result.key === key ? result.problem : "";
  return { videoRef, streamRef, status, problem, cameras, hasAudio: result.hasAudio, retry, stop, frameReady };
}
