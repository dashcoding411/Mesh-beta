import { BrickWall, House, Newspaper, Sparkles, Sprout } from "lucide-react";
import { navigate } from "@/lib/router";
import HomeHeader from "@/app/shell/HomeHeader";

// Mesh's code is public, so anyone can check the ranking for themselves.
const SOURCE_URL = "https://github.com/dashcoding411/Mesh-beta";
const RANKING_URL = `${SOURCE_URL}/blob/mesh-rebuild/src/lib/algorithm.js`;

// Short on purpose: each line is a fact someone can check, said once.
const SECTIONS = [
  {
    id: "home", icon: House, title: "Your feed ends. On purpose.",
    lines: [
      "Home is the people you follow, and your own posts, newest first.",
      "Nothing's boosted or pushed down. When you've seen it all, it stops.",
    ],
  },
  {
    id: "for-you", icon: Sparkles, title: "No secret algorithm. Read ours.",
    lines: [
      "For you and Flicks recommend posts from people you don't follow.",
      "They count saves and shares, who you follow and interact with, your topics, and how new a post is. Never how long anyone watched.",
      "Tap ••• on a post to see why it's there, or switch For you to Newest.",
    ],
    link: { label: "Read the code", href: RANKING_URL },
  },
  {
    id: "news", icon: Newspaper, title: "We don't pick your news. We show who wrote it.",
    lines: [
      "Journalists Mesh has verified publish their own stories. Mesh doesn't write, edit or approve them.",
      "Every story shows the writer's outlet, region and any political ties, and lists its sources.",
      "Opinion is labelled and corrections sit at the top. News is newest first, never ranked by clicks.",
    ],
    link: { label: "Read the news", to: "/news" },
  },
  {
    id: "time", icon: BrickWall, title: "Set a limit. Mesh keeps it.",
    lines: [
      "Hit your daily limit and Home, Search, Circles and Flicks lock until midnight. There's no ignore button.",
      "Raising a limit takes 24 hours, so 1am you can't undo it. Messages, calls and News always work.",
    ],
    link: { label: "Set your limits", to: "/account/brick" },
  },
  {
    id: "ads", icon: Sprout, title: "Ads you can see through.",
    lines: [
      "Ads are labelled, and each one says why you're seeing it.",
      "They're matched to your town, age or chosen topics, never to what you do here. Google ads are opt-in, 18+ and never personalised.",
      "Your data is never sold.",
    ],
    link: { label: "Privacy policy", to: "/legal/privacy" },
  },
];

// A real link (it works as plain HTML before the app loads) that moves
// within the app once it's running.
const inApp = (to) => (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
  e.preventDefault();
  navigate(to);
};

/**
 * The page's content. `standalone` is the static HTML drawn at build time
 * (scripts/prerender.mjs), which needs its own heading; in the app, the
 * header has it.
 */
export function HowMeshWorksBody({ standalone = false }) {
  return (
    <article className="mx-auto max-w-2xl px-4 pb-16 pt-6 md:px-6">
      {standalone && (
        <>
          <h1 className="font-display text-title-1">How Mesh works</h1>
          <p className="mt-2 text-body text-fg-muted">What decides what you see, in plain words.</p>
        </>
      )}
      <div className={`space-y-4 ${standalone ? "mt-8" : ""}`}>
        {SECTIONS.map(({ id, icon: Icon, title, lines, link }) => (
          <section key={id} id={id} aria-labelledby={`${id}-h`} className="scroll-mt-20 rounded-card border border-line bg-surface p-5">
            <Icon size={22} className="text-accent-text" aria-hidden="true" />
            <h2 id={`${id}-h`} className="mt-3 text-title-3">{title}</h2>
            <ul className="mt-2 space-y-1.5">
              {lines.map((line) => <li key={line} className="text-callout text-fg-muted">{line}</li>)}
            </ul>
            {link && (
              <a href={link.href || link.to} onClick={link.to ? inApp(link.to) : undefined}
                {...(link.href ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                className="mt-3 inline-flex min-h-6 items-center text-callout font-semibold text-accent-text hover:underline">
                {link.label}
              </a>
            )}
          </section>
        ))}
      </div>
      <p className="mt-8 text-caption text-fg-subtle">
        All of Mesh's code is public. <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent-text hover:underline">See it on GitHub</a>
      </p>
    </article>
  );
}

/** How Mesh works, at /how-mesh-works. Anyone can read it, signed in or not. */
export default function HowMeshWorks() {
  return (
    <>
      <HomeHeader section="how" />
      <div data-scroll className="min-h-0 flex-1 overflow-y-auto">
        <HowMeshWorksBody />
      </div>
    </>
  );
}
