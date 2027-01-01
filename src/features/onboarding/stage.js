// Runs the intro: as the page scrolls from stop to stop the phone turns once
// round its axle, the page behind it turns over with it, and the next part of
// Mesh is on the screen when it comes back round. React draws the words
// (Intro.jsx); this moves them, so scrolling never waits for a render.
import { motionReduced, tintBar } from "@/lib/appearance";
import { lands, PHONE, standing, startPhone } from "./phone";
import { ALONG, PICTURES, STOPS } from "./story";

const TURN = Math.PI * 2;
const ACROSS = [ALONG[1], -ALONG[0]];
const LAST = STOPS.length - 1;
// After a stop: when each step's number pops onto the phone, and when a second picture takes over.
const NUMBERS = [350, 1500, 2900], CHANGES = 2500, REST = 16000;

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = clamp(t); return t * t * t * (t * (t * 6 - 15) + 10); };

export function runStage({ scroller, stage, onStop }) {
  const $ = (q) => stage.querySelector(q), $$ = (q) => [...stage.querySelectorAll(q)];
  const canvas = document.createElement("canvas"), flat = $("[data-flat]"), still = $("[data-still]");
  canvas.className = "intro-canvas";
  $("[data-canvas]").replaceChildren(canvas);
  const panels = $$("[data-panel]"), layers = $$("[data-layer]"), strip = $("[data-names]"), names = $$("[data-name]");
  const inked = $$("[data-ink]"), pins = $$("[data-pin]"), foot = $("[data-foot]");
  let phone = null;
  try { phone = startPhone(canvas); } catch (e) { if (import.meta.env?.DEV) console.error(e); }
  if (!phone) { flat.hidden = false; still.hidden = true; }

  /* Where things are */
  const slots = {};
  let page = { w: 1, h: 1 }, places = [], starts = [], row = { x: 0, y: 0 }, roof = 0, dpr = 1;
  const measure = () => {
    const box = stage.getBoundingClientRect();
    if (!box.width || !box.height) return;
    page = { w: box.width, h: box.height };
    dpr = Math.min(window.devicePixelRatio || 1, 2.5, Math.sqrt(5.5e6 / (page.w * page.h)));
    for (const s of $$("[data-slot]")) {
      const r = s.getBoundingClientRect();
      slots[s.dataset.slot] = {
        x: r.left + r.width / 2 - box.left - page.w / 2, y: page.h / 2 - (r.top + r.height / 2 - box.top),
        // From the back the phone lies across the page (166 mm wide, 145 tall).
        size: s.dataset.slot === "bored" ? Math.min(r.height / 145, r.width / 160) : Math.min(r.height / (PHONE.height * 1.03), r.width / (PHONE.width * 1.3)),
      };
    }
    starts = names.map((n) => ({ left: n.offsetLeft, middle: n.offsetLeft + n.offsetWidth / 2 }));
    const line = strip.parentElement.getBoundingClientRect(), pad = parseFloat(getComputedStyle(strip.parentElement).paddingLeft);
    row = { x: line.left + pad - box.left - page.w / 2, y: page.h / 2 - (line.top + line.height / 2 - box.top) };
    places = inked.map((el) => {
      const r = el.getBoundingClientRect();
      return [r.left + r.width / 2 - box.left - page.w / 2, page.h / 2 - (r.top + r.height / 2 - box.top)];
    });
    roof = $("header").getBoundingClientRect().bottom - box.top;
    const f = foot.getBoundingClientRect();
    slots.foot = f.width ? page.h / 2 - (f.top - box.top) : -Infinity;
    wake();
  };
  const slotOf = (i) => slots[i === 0 ? "hello" : i === LAST ? "bored" : "part"];

  /* Pictures: the first two straight away, the rest once those are up */
  let gone = false;
  const fetchPicture = (id) => new Promise((done) => {
    if (gone || !phone || phone.has(id)) return done();
    const img = new Image();
    img.src = PICTURES[id];
    img.decode().then(() => { if (!gone) { phone.load(id, img); wake(); } }).catch(() => {}).finally(done);
  });
  const fetchAll = async () => {
    await fetchPicture("lock");
    if (gone || !phone) return;
    canvas.style.opacity = 1;
    setTimeout(() => { still.hidden = true; }, 450);
    for (const id of Object.keys(PICTURES)) await fetchPicture(id);
  };

  /* Time */
  const calm = motionReduced();
  let shown = 0, raf = 0, before = 0, arrived = 0, at = -1, jump = null, popped = 0, slow = 0;
  const lean = { x: 0, y: 0, tx: 0, ty: 0 };
  const target = () => clamp(scroller.scrollTop / page.h, 0, LAST);

  const frame = (now) => {
    raf = 0;
    const dt = Math.min(64, now - (before || now - 16)); before = now;
    // Too slow for this device: draw fewer pixels rather than dropping frames.
    slow = dt > 30 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 14 && dpr > 1) { dpr = Math.max(1, dpr * 0.8); slow = 0; }

    let a, b, t;
    if (jump) {
      const k = clamp((now - jump.from) / 950);
      [a, b] = jump.a < jump.b ? [jump.a, jump.b] : [jump.b, jump.a];
      t = jump.a < jump.b ? k : 1 - k;
      if (k === 1) { shown = jump.b; jump = null; }
    } else {
      const to = target();
      shown += (to - shown) * (calm ? 1 : 1 - Math.exp(-dt / 85));
      if (Math.abs(to - shown) < 0.0006) shown = to;
      a = Math.min(LAST - 1, Math.floor(shown)); b = a + 1; t = shown - a;
    }
    const near = t < 0.5 ? a : b, away = Math.min(t, 1 - t); // the closest stop, and how far off it is
    const settled = away < 0.02;
    if (near !== at) { at = near; onStop(at); tintBar(STOPS[at].page); }
    if (!settled || jump) arrived = 0; else arrived ||= now;
    const since = arrived ? now - arrived : 0;

    /* The phone */
    const e = calm ? (t < 0.5 ? 0 : 1) : smooth(clamp((t - 0.03) / 0.94));
    const A = STOPS[a], B = STOPS[b], from = slotOf(a), to = slotOf(b);
    if (!from || !to) return;
    const start = A.back ? 0.5 : 0, whole = (B.back ? 0.5 : 1) + (A.back ? 0.5 : 0);
    const local = e * whole * TURN;
    const drift = calm ? 0 : clamp(since / 1500) * clamp((REST - since) / 3000);
    lean.x += (lean.tx - lean.x) * (1 - Math.exp(-dt / 160)); lean.y += (lean.ty - lean.y) * (1 - Math.exp(-dt / 160));
    const deg = Math.PI / 180;
    const yaw = (mix(A.tilt[0], B.tilt[0], e) + drift * 2.4 * Math.sin(now / 1500) + lean.x * 7) * deg;
    const pitch = (mix(A.tilt[1], B.tilt[1], e) + drift * 1.4 * Math.sin(now / 1900 + 1) + lean.y * 5) * deg;
    const roll = mix(A.tilt[2], B.tilt[2], e) * deg;
    const turn = standing(ALONG, -(start * TURN + local), yaw, pitch, roll);
    // Seen from the back the phone lies across the page, so it's small enough to fit by then.
    const grown = from.size > to.size ? smooth(clamp(e * 1.9)) : from.size < to.size ? smooth(clamp(e * 1.9 - 0.9)) : e;
    const size = mix(from.size, to.size, grown);
    const stand = [mix(from.x, to.x, e), mix(from.y, to.y, e) + drift * 3 * Math.sin(now / 1300), 0];
    const over = calm ? (e ? Math.PI : 0) : Math.min(Math.PI, local);
    const half = local > Math.PI;
    // which picture: the last one before the turn, the first one after it, and a second one after a moment there
    const second = near === (half || e === 1 ? b : a) && STOPS[near].screens[1] && since > CHANGES;
    const first = half ? B.screens[0] : A.screens[0];
    const change = second ? clamp((since - CHANGES) / 900) : 0;
    // the camera's flash goes off as its back comes past, on the way into Rolls
    if (!calm && a === 0 && b === 1 && !jump && half && !popped && target() > shown) popped = now;
    const pop = popped ? Math.max(0, 1 - (now - popped) / 420) ** 2 : 0;
    const reach = slots.foot === -Infinity ? -1e5 : mix(a === 0 ? -1e5 : (slots.foot - stand[1]) / ALONG[1], b === LAST ? -1e5 : (slots.foot - stand[1]) / ALONG[1], a === 0 ? smooth(e * 2 - 1) : b === LAST ? smooth(e * 2) : 0);
    if (phone) {
      phone.draw({
        width: page.w, height: page.h, dpr, turn, stand, size, over, along: ALONG, reach: [Math.max(reach, -1e5), 1e5], pop,
        from: A.page, to: B.page, ink: A.ink, inkNext: B.ink,
        screen: first, screenNext: second ? STOPS[near].screens[1] : first, next: change,
        lit: B.back && half ? 0 : 1, roof,
      });
    } else flatten({ turn, stand, size, front: change > 0.5 ? STOPS[near].screens[1] : first, page: over > Math.PI / 2 ? B.page : A.page });

    /* The words */
    const p = jump ? null : a + t;
    const seen = (i) => (jump ? (i === a ? clamp(1 - t * 4) : i === b ? clamp(1 - (1 - t) * 4) : 0) : clamp(1.15 - Math.abs(p - i) * 4.6));
    panels.forEach((el) => fade(el, seen(+el.dataset.panel)));
    layers.forEach((el) => fade(el, el.dataset.layer === "hello" ? seen(0) : el.dataset.layer === "bored" ? seen(LAST) : jump ? Math.max(...STOPS.map((_, i) => (i && i < LAST ? seen(i) : 0))) : clamp(Math.min(p, LAST - p) * 5 - 3)));
    const place = (i) => (i < 1 ? starts[0].left - page.w * 0.6 : i > LAST - 1 ? starts[LAST - 2].left + page.w * 0.6 : starts[i - 1].left);
    const along = jump ? mix(place(a), place(b), e) : mix(place(a), place(b), smooth(t));
    strip.style.transform = `translate3d(${-along}px,0,0)`;

    /* Ink: the header and the names change colour as the turning page passes each of them */
    const edge = (Math.hypot(page.w, page.h) / 2 + Math.hypot(stand[0], stand[1])) * Math.cos(over);
    const ink = (el, x, y) => {
      const mine = (x - stand[0]) * ACROSS[0] + (y - stand[1]) * ACROSS[1] > edge ? B : A;
      if (el.dataset.page !== mine.id) { el.dataset.page = mine.id; el.style.setProperty("--page", mine.page); el.style.setProperty("--ink", mine.ink); }
    };
    inked.forEach((el, i) => ink(el, ...places[i]));
    names.forEach((el, i) => {
      el.style.opacity = clamp(1 - Math.abs((jump ? mix(a, b, e) : a + smooth(t)) - (i + 1)) * 1.4, 0.26, 1);
      ink(el, row.x + starts[i].middle - along, row.y);
    });

    /* The numbers on the phone */
    const steps = STOPS[near].steps || [], showing = change > 0.5 ? 1 : 0;
    pins.forEach((el, i) => {
      const step = steps[i], on = step && settled && !jump && (step.screen || 0) === showing && (calm || since > NUMBERS[i]);
      el.dataset.on = on ? "1" : "";
      if (!step) return;
      const [x, y] = lands(turn, stand, size, [(step.at[0] / 300 - 0.5) * 68, (0.5 - step.at[1] / 650) * 147.33, 4.1]);
      el.style.transform = `translate3d(${x + page.w / 2}px,${page.h / 2 - y}px,0)`;
      el.style.setProperty("--page", STOPS[near].page); el.style.setProperty("--ink", STOPS[near].ink);
    });
    panels.forEach((el) => { if (+el.dataset.panel === near) el.dataset.step = !settled ? "0" : calm ? "3" : String(NUMBERS.filter((ms) => since > ms).length); });

    if (jump || shown !== target() || pop > 0 || (arrived && since < REST) || Math.abs(lean.tx - lean.x) + Math.abs(lean.ty - lean.y) > 0.004) wake(); else before = 0;
  };
  const fade = (el, o) => { el.style.opacity = o; el.style.pointerEvents = o > 0.6 ? "" : "none"; };
  const wake = () => { if (!raf && !gone) raf = requestAnimationFrame(frame); };

  /* Without WebGL: the same turn with two flat sides */
  const flatten = ({ turn: m, stand, size, front, page: colour }) => {
    stage.style.backgroundColor = colour;
    flat.style.setProperty("--mm", `${size}px`);
    const f = [1, -1, 1]; // the page's y points down
    const k = m.map((v, i) => v * f[i % 3] * f[(i / 3) | 0]);
    flat.style.transform = `translate3d(${stand[0] + page.w / 2}px,${page.h / 2 - stand[1]}px,0) matrix3d(${k[0]},${k[1]},${k[2]},0,${k[3]},${k[4]},${k[5]},0,${k[6]},${k[7]},${k[8]},0,0,0,0,1)`;
    const img = flat.querySelector("img");
    if (img.dataset.id !== front) { img.dataset.id = front; img.src = PICTURES[front]; }
  };

  /* Getting about */
  const go = (i) => {
    const now = Math.round(jump ? jump.b : shown);
    if (i === now) { scroller.scrollTo({ top: i * page.h, behavior: calm ? "auto" : "smooth" }); return; }
    if (!calm) jump = { a: now, b: i, from: performance.now() };
    shown = i;
    scroller.scrollTop = i * page.h;
    wake();
  };
  // With a mouse or trackpad, a scroll that stops part way finishes the turn
  // it started. On a touch screen CSS scroll snapping does this (Intro.jsx).
  let settle = 0, last = 0, heading = 1;
  const mouse = window.matchMedia?.("(hover: hover) and (pointer: fine)").matches;
  const onScroll = () => {
    const top = scroller.scrollTop;
    if (top !== last) { heading = top > last ? 1 : -1; last = top; }
    wake();
    if (!mouse || jump) return;
    clearTimeout(settle);
    settle = setTimeout(() => {
      const p = scroller.scrollTop / page.h, off = p - Math.round(p);
      if (p >= LAST || Math.abs(off) < 0.004) return;
      const to = heading > 0 ? (p - Math.floor(p) > 0.05 ? Math.ceil(p) : Math.floor(p)) : (Math.ceil(p) - p > 0.05 ? Math.floor(p) : Math.ceil(p));
      scroller.scrollTo({ top: to * page.h, behavior: "smooth" });
    }, 130);
  };
  const onMove = (e) => {
    if (calm || e.pointerType !== "mouse") return;
    lean.tx = (e.clientX / page.w) * 2 - 1; lean.ty = (e.clientY / page.h) * 2 - 1;
    wake();
  };
  const onLost = (e) => { e.preventDefault(); phone = null; canvas.style.opacity = 0; flat.hidden = false; wake(); };
  const watch = new ResizeObserver(() => {
    const i = Math.round(shown), was = page.h;
    measure();
    if (Math.abs(was - page.h) > 1 && was > 1 && scroller.scrollTop / was <= LAST) { shown = i; scroller.scrollTop = i * page.h; }
  });

  scroller.addEventListener("scroll", onScroll, { passive: true });
  stage.addEventListener("pointermove", onMove, { passive: true });
  canvas.addEventListener("webglcontextlost", onLost);
  watch.observe(stage);
  document.fonts?.ready.then(() => { if (!gone) measure(); });
  measure();
  shown = target();
  fetchAll();
  return {
    go,
    stop() {
      gone = true;
      cancelAnimationFrame(raf); clearTimeout(settle); watch.disconnect();
      scroller.removeEventListener("scroll", onScroll);
      stage.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("webglcontextlost", onLost);
      phone?.stop();
      canvas.remove();
      tintBar(null);
    },
  };
}
