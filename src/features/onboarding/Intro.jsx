import { useEffect, useRef, useState } from "react";
import { LogoMark } from "@/components/ui/LogoMark";
import still from "./screens/still.webp";
import { runStage } from "./stage";
import { STOPS } from "./story";

const PARTS = STOPS.filter((s) => s.name);
const colours = (s) => ({ "--page": s.page, "--ink": s.ink });

/**
 * The intro: a 3D phone that turns on its axle as you scroll, once for each
 * part of Mesh, with how that part works beside it. The words are all in the
 * page from the start (it also arrives as plain HTML, see Welcome.jsx);
 * stage.js shows the ones for the stop you're at and turns the phone.
 *
 * `scroller` is a ref to the page's scrolling element. `account`, `hello` and
 * `bored` are the buttons for the header, the first screen and the last.
 */
export default function Intro({ scroller, account, hello, bored }) {
  const stage = useRef(null), running = useRef(null);
  const [at, setAt] = useState(0);
  useEffect(() => {
    const it = runStage({ scroller: scroller.current, stage: stage.current, onStop: setAt });
    running.current = it;
    return () => { running.current = null; it.stop(); };
  }, [scroller]);
  const go = (i) => running.current?.go(i);

  return (
    <div className="intro-story relative" style={{ height: `${STOPS.length * 100}dvh` }}>
      {STOPS.map((s, i) => <div key={s.id} className="intro-stop" style={{ top: `${i * 100}dvh` }} aria-hidden="true" />)}

      <div ref={stage} className="intro-stage" style={colours(STOPS[0])}>
        <div data-slot="hello" className="intro-slot intro-slot-cover" aria-hidden="true"><img data-still src={still} alt="" fetchPriority="high" /></div>
        <div data-canvas aria-hidden="true" className="absolute inset-0" />
        <div data-flat hidden aria-hidden="true" className="intro-flat"><img alt="" /><span><LogoMark size={64} /></span></div>

        {/* The first and last screens, and the ones between */}
        <div data-layer="hello" className="intro-layer intro-cover" onFocusCapture={() => go(0)}>
          <div data-panel="0" className="intro-words" style={{ opacity: 1 }}>{hello}</div>
        </div>
        <div data-layer="part" className="intro-layer intro-part" style={{ opacity: 0 }}>
          <div data-slot="part" className="intro-slot" />
          <div className="intro-words">
            <div data-foot className="intro-foot" aria-hidden="true" />
            <div className="intro-names" aria-hidden="true">
              <div data-names>{PARTS.map((s) => <span key={s.id} data-name>{s.name}</span>)}</div>
            </div>
            <div className="grid">
              {STOPS.map((s, i) => s.name && (
                <section key={s.id} data-panel={i} data-step="0" aria-labelledby={`intro-${s.id}`} className="intro-panel" style={{ ...colours(s), opacity: 0 }}>
                  <h2 id={`intro-${s.id}`}><span className="sr-only">{s.name}: </span>{s.line}</h2>
                  <ol>
                    {s.steps.map((step, n) => <li key={step.says}><span aria-hidden="true">{n + 1}</span>{step.says}</li>)}
                  </ol>
                </section>
              ))}
            </div>
          </div>
        </div>
        <div data-layer="bored" className="intro-layer intro-cover" style={{ opacity: 0, pointerEvents: "none" }} onFocusCapture={() => go(STOPS.length - 1)}>
          <div data-slot="bored" className="intro-slot intro-slot-cover" />
          <div data-panel={STOPS.length - 1} className="intro-words">{bored}</div>
        </div>

        <div aria-hidden="true">
          {[1, 2, 3].map((n) => <span key={n} data-pin className="intro-pin"><b>{n}</b></span>)}
        </div>

        <header className="intro-header pt-safe">
          <nav aria-label="Parts of Mesh">
            {STOPS.map((s, i) => (
              <button key={s.id} type="button" data-ink onClick={() => go(i)} aria-current={i === at ? "step" : undefined}
                data-past={i <= at || undefined} data-end={!s.name || undefined}>
                <span>{s.name || (i ? "The end" : "Start")}</span>
              </button>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <span data-ink className="flex items-center gap-2 text-[color:var(--ink)]">
              <LogoMark size={30} />
              <span className="font-display text-title-2 font-extrabold tracking-tight">Mesh</span>
            </span>
            <span className="flex-1" />
            {account}
          </div>
        </header>
      </div>
    </div>
  );
}
