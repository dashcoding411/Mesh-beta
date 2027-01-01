import { useEffect, useRef } from "react";
import { authPath, navigate } from "@/lib/router";
import { DOCUMENT_TITLES } from "@/legal/titles.js";
import Intro from "./Intro";

const NEVER = [
  "Sell your data",
  "Target ads based on what you do",
  "Let you skip your own limits",
  "Allow AI-generated photos or videos",
  "Charge for safety tools",
  "Let AI decide your appeal",
];

// This page also arrives as plain HTML, before the app has loaded
// (scripts/prerender.mjs draws it at build time), so everything that goes
// somewhere is a real link: it works straight away, opens in a new tab, and
// search engines can follow it. Once the app is running the same link moves
// within it instead of loading a page.
const inApp = (to) => (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
  e.preventDefault();
  navigate(typeof to === "function" ? to() : to);
};

/**
 * The front door for people who haven't used Mesh: what each part is and how
 * it works, on a phone that turns as you scroll (Intro.jsx), then sign up or
 * look around. Shown at /welcome, and at / the first time a signed-out
 * visitor arrives.
 */
export default function Welcome({ signedIn, onBrowse }) {
  const scroller = useRef(null);
  const signUp = inApp(() => authPath("signup"));
  const logIn = inApp(() => authPath("login"));
  // Signing up is the likeliest next tap, so its page is fetched while this one is read.
  useEffect(() => {
    if (signedIn) return undefined;
    const t = setTimeout(() => { import("@/features/auth/AuthPage").catch(() => {}); }, 1500);
    return () => clearTimeout(t);
  }, [signedIn]);

  const cta = (
    <div className="intro-buttons">
      {signedIn ? (
        <button type="button" className="intro-button press" onClick={onBrowse}>Back to Mesh</button>
      ) : (
        <>
          <a href="/signup" className="intro-button press" onClick={signUp}>Sign up, it's free</a>
          <button type="button" className="intro-button intro-button-quiet press" onClick={onBrowse}>Look around first</button>
        </>
      )}
    </div>
  );

  return (
    <div ref={scroller} data-scroll className="intro">
      {/* Without JavaScript nothing turns, so the words simply follow each other. */}
      <noscript><style>{".intro-story{height:auto!important}.intro-stage{position:static;height:auto;overflow:visible}.intro-header{position:static}.intro-header nav,.intro-names,.intro-slot,.intro-stop{display:none}.intro-layer,.intro-words{position:static!important;opacity:1!important;transform:none!important}.intro-panel{grid-area:auto;opacity:1!important;padding-top:32px;color:#f4f4f5}.intro-panel h2 span{position:static;width:auto;height:auto;clip:auto;margin:0}.intro-panel li span{box-shadow:inset 0 0 0 1.5px #f4f4f5}"}</style></noscript>
      <main>
        <Intro scroller={scroller}
          account={!signedIn && (
            <>
              <a href="/login" data-ink className="intro-link press" onClick={logIn}>Log in</a>
              <a href="/signup" data-ink className="intro-button intro-button-small press" onClick={signUp}>Sign up</a>
            </>
          )}
          hello={(
            <>
              <h1>Social media for humans.</h1>
              <p>A shared disposable camera for every night out, real news, and an app that knows when to stop.</p>
              {cta}
              <small>16 and over. Made in Brisbane.</small>
            </>
          )}
          bored={(
            <>
              <h2>Get bored again.</h2>
              <p>Boredom is when your mind wanders, and that's where ideas and plans come from. Mesh gives it back.</p>
              {cta}
            </>
          )} />

        <section aria-labelledby="never" className="intro-after">
          <h2 id="never">Mesh will never</h2>
          <ul>{NEVER.map((n) => <li key={n}>{n}</li>)}</ul>
          <p>
            Slurs and attacks are caught before they post, not after they spread, and every block can be appealed to a person.
            Ads are labelled. Editing your own photos is fine. Fakes aren't.
          </p>
          <p className="intro-links">
            <a href="/how-mesh-works" onClick={inApp("/how-mesh-works")}>How Mesh works</a>
            <a href="/news" onClick={inApp("/news")}>Read the news</a>
            <a href="/whats-on" onClick={inApp("/whats-on")}>See what's on</a>
          </p>
          <footer className="pb-safe">
            <nav aria-label="Policies">
              {Object.entries(DOCUMENT_TITLES).map(([id, title]) => (
                <a key={id} href={`/legal/${id}`} onClick={inApp(`/legal/${id}`)}>{title}</a>
              ))}
              <a href="/licenses.txt" target="_blank" rel="noopener">Open-source licences</a>
            </nav>
          </footer>
        </section>
      </main>
    </div>
  );
}
