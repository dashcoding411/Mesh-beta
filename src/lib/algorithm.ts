// Feed ranking, for For you (in Search) and Flicks. Home isn't ranked: it's
// the people you follow, newest first (latestFirst).
//
// A post earns its place through what people do that says it was worth it:
// saves, sends and reposts above likes, then comments; people you follow
// and authors you interact with; the topics you picked; and how new it is.
// How long anyone watched never counts: optimising for watch time is how
// feeds learn to hook people. The code is public, and the How Mesh works
// page says the same in plain words (features/help/HowMeshWorks.jsx).
//
// Each post's score is divided by its length in minutes, so formats of very
// different lengths compete fairly, and FORMAT_FLOORS gives each format a
// share of the first slots. Borderline posts aren't amplified beyond the
// author's followers and are spaced apart; reports reduce reach, and enough
// of them hold a post for review. Every ranked post keeps a plain-words
// reason for being there ("Why am I seeing this?", explainPick).

import { tsMillis, isHeld } from "@/data";
import { interestById } from "./interests";
import { assessText, hitsHiddenWords } from "@/lib/safety/moderation";
import { crowdCopies, recommendable, settled } from "@/lib/safety/fresh";
import type { TimeLike } from "./format";

/** The parts of a post the ranking reads (posts carry more; it keeps them). */
export interface RankedPost {
  id: string;
  kind: string;
  authorId: string;
  authorName?: string;
  title?: string;
  text?: string;
  poll?: { options: string[] } | null;
  duration?: number;
  topics?: string[];
  createdAt?: TimeLike;
  likeCount?: number;
  saveCount?: number;
  sendCount?: number;
  repostCount?: number;
  commentCount?: number;
  freshLikes?: number;
  freshSaves?: number;
  freshSends?: number;
  freshReposts?: number;
  freshComments?: number;
  repostedBy?: Array<{ uid: string; username?: string; at: number }>;
  aiGenerated?: boolean;
  reportCount?: number;
  lastServedRank?: number;
}

/** Who's looking: the viewer's follows, affinity per author, topics and filters. */
export interface RankContext {
  followingSet?: Set<string>;
  affinity?: Map<string, number>;
  myUid?: string | null;
  interests?: string[];
  hiddenWords?: string[];
  hideAi?: boolean;
}

const textOf = (p: RankedPost) => `${p.title || ""}\n${p.text || ""}\n${p.poll ? p.poll.options.join("\n") : ""}`;
const verdicts = new Map<string, string>(); // post id + text length -> "ok" | "quoted" | "borderline" | "block"
function levelOf(post: RankedPost): string {
  const key = `${post.id}:${(post.text || "").length}`;
  if (!verdicts.has(key)) verdicts.set(key, assessText(textOf(post)).level);
  return verdicts.get(key) as string;
}
// "quoted" (abuse quoted to call it out) is deliberately not held back.
const borderline = (post: RankedPost) => levelOf(post) === "borderline";

/** Removes held posts, hidden-word matches and blocked content (the viewer's own posts are kept). */
// `hideAi` drops posts labelled as edited with AI.
export function screenForViewer<T extends RankedPost>(posts: T[], { myUid, hiddenWords = [], hideAi = false }: RankContext = {}): T[] {
  return posts.filter((p) => p.authorId === myUid
    || (!isHeld(p) && !(hideAi && p.aiGenerated) && !hitsHiddenWords(textOf(p), hiddenWords) && levelOf(p) !== "block"));
}

const SESSION_SEED = Math.random() * 1000;

function jitter(id: string): number {
  let h = SESSION_SEED;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 997;
  return h / 997;
}

// A post's length in minutes: the score's denominator. Uses a video's real
// duration when known and reading time for text.
const ATTENTION_MINUTES: Record<string, number> = { post: 0.25, text: 0.15, short: 0.3, video: 6 };

function attentionCost(post: RankedPost): number {
  const base = ATTENTION_MINUTES[post.kind] ?? 0.5;
  if (post.kind === "video" && (post.duration || 0) > 0) return Math.max(3, (post.duration || 0) / 60);
  if (post.kind === "post" || post.kind === "text") {
      const words = (post.text || "").trim().split(/\s+/).filter(Boolean).length;
    return Math.max(base, words / 220); // ~220 wpm
  }
  return base;
}

// Component scores

// Interest: past affinity with the author.
function interestValue(post: RankedPost, affinity: Map<string, number>): number {
  const raw = affinity.get(post.authorId) || 0;
  if (raw < 0) return Math.max(raw * 0.8, -12); // negatives bite, but bounded
  return Math.min(Math.log2(1 + raw) * 2.2, 9);
}

// Social: follows, reposts by followed accounts, and comment activity.
// Comments count for less than saves and sends: a fight gets plenty of them.
function socialValue(post: RankedPost, followingSet: Set<string>): number {
  const connected = followingSet.has(post.authorId);
  const msi = Math.log2(1 + settled(post.commentCount, post.freshComments)) * 0.9;
  const vouches = post.repostedBy?.length || 0;
  return (connected ? 4 : 0) + msi * (connected ? 1.5 : 1) + Math.log2(1 + vouches) * 3;
}

// Endorsement: saves and sends weigh more than likes. Those from accounts
// under a week old count a quarter (lib/safety/fresh.js), so new accounts can't lift a post.
function endorsementValue(post: RankedPost): number {
  return (
    Math.log2(1 + settled(post.likeCount, post.freshLikes)) * 0.9 +
    Math.log2(1 + settled(post.saveCount, post.freshSaves)) * 1.8 +
    Math.log2(1 + settled(post.sendCount, post.freshSends)) * 2.6 +
    Math.log2(1 + settled(post.repostCount, post.freshReposts)) * 2.2
  );
}

function freshnessValue(post: RankedPost): number {
  const ageHours = (Date.now() - tsMillis(post.createdAt)) / 3.6e6;
  return 6 * Math.pow(0.5, ageHours / 20) + 0.3;
}

// Damps engagement by the slot a post was last served in, to counter position bias.
function positionBiasFactor(post: RankedPost): number {
  const lastRank = post.lastServedRank;
  if (typeof lastRank !== "number" || lastRank < 0) return 1;
  return 1 / (1 + Math.log2(1 + lastRank) * 0.15);
}

// Capped boost for posts tagged with the viewer's interests.
function interestValue2(post: RankedPost, interests: string[]): number {
  if (!interests?.length || !post.topics?.length) return 0;
  const hits = post.topics.filter((t) => interests.includes(t)).length;
  return Math.min(hits, 2) * 2.5;
}

export function scorePost(post: RankedPost, { followingSet = new Set(), affinity = new Map(), myUid, interests = [] }: RankContext): number {
  // Scale endorsements by cost before dividing, so a like is worth the same on any length.
  const durationWeight = Math.sqrt(attentionCost(post) / 0.3);

  const earned =
    (interestValue(post, affinity) +
      socialValue(post, followingSet) +
      endorsementValue(post) * positionBiasFactor(post) * durationWeight) /
    attentionCost(post);

  // Freshness and jitter are added outside the per-minute term.
  let score = earned + freshnessValue(post) + interestValue2(post, interests) + jitter(post.id) * 2;

  if (post.authorId === myUid) score -= 3;

  // Borderline posts sink for non-followers; each report (up to five) costs reach.
  if (borderline(post) && post.authorId !== myUid && !followingSet?.has(post.authorId)) score -= 8;
  score -= Math.min(post.reportCount || 0, 5) * 0.8;

  return score;
}

// Feed assembly

// Minimum share of the first slots per format, when enough candidates exist.
export const FORMAT_FLOORS: Record<string, number> = { post: 0.2, text: 0.15, short: 0.2, video: 0.1 };

const FLOOR_WINDOW = 20;
const MAX_RUN_PER_KIND = 2;
const MAX_PER_AUTHOR_IN_WINDOW = 2;
const AUTHOR_WINDOW = 6;
const BORDERLINE_GAP = 8;

// Borderline posts are never recommended to non-followers, nor are fresh
// ones no established account has engaged with yet, nor a fresh farm's
// copies of one script (lib/safety/fresh.js).
function forViewer<T extends RankedPost>(posts: T[], ctx: RankContext): T[] {
  const copies = crowdCopies(posts);
  return screenForViewer(posts, ctx).filter((p) => p.authorId === ctx.myUid || ctx.followingSet?.has(p.authorId)
    || (!borderline(p) && recommendable(p) && !copies.has(p.id)));
}

/** Home feeds: newest activity first (a repost counts when it was reposted), screened like rankFeed. */
export function latestFirst<T extends RankedPost>(posts: T[], ctx: RankContext): T[] {
  const at = (p: T) => Math.max(tsMillis(p.createdAt), ...(p.repostedBy || []).map((r) => r.at));
  return forViewer(posts, ctx).sort((a, b) => at(b) - at(a));
}

// Why each ranked post is where it is, in plain words, kept for the visit
// so its menu can say ("Why am I seeing this?").
const reasons = new Map<string, string[]>();
const keepReasons = (id: string, list: string[]) => {
  if (reasons.size > 1500) [...reasons.keys()].slice(0, 500).forEach((k) => reasons.delete(k));
  reasons.set(id, list);
};

/**
 * Why `post` was picked for this viewer: one or two short sentences, the
 * strongest reason first. The same signals the score uses, said plainly.
 */
export function explainPick(post: RankedPost, { followingSet = new Set(), affinity = new Map(), interests = [] }: RankContext = {}): string[] {
  const name = post.authorName ? `@${post.authorName}` : "this account";
  const found: Array<[number, string]> = [];
  if (followingSet.has(post.authorId)) found.push([20, `You follow ${name}.`]);
  const topic = (post.topics || []).map((t) => interests.includes(t) && interestById(t)).find(Boolean);
  if (topic) found.push([interestValue2(post, interests) + 1, `It's about ${topic.label}, one of your topics.`]);
  const liked = interestValue(post, affinity);
  if (liked >= 2) found.push([liked, `You often like or reply to ${name}'s posts.`]);
  const vouched = endorsementValue(post);
  if (vouched >= 3) found.push([vouched, "People have been saving and sharing it."]);
  const ageHours = (Date.now() - tsMillis(post.createdAt)) / 3.6e6;
  if (ageHours < 24) found.push([freshnessValue(post) * 0.6, "It's new on Mesh."]);
  const out = found.sort((a, b) => b[0] - a[0]).slice(0, 2).map(([, why]) => why);
  return out.length ? out : ["It's recent. For you shuffles a little each visit."];
}

/** The reasons kept for a post this visit, or null if it wasn't ranked. */
export const whyPicked = (id: string): string[] | null => reasons.get(id) || null;

/** Keeps a reason for posts shown without ranking (For you set to Newest). */
export const noteWhy = (id: string, list: string[]): void => keepReasons(id, list);

export function rankFeed<T extends RankedPost>(posts: T[], ctx: RankContext): Array<T & { servedRank: number }> {
  const pool = forViewer(posts, ctx);
  for (const p of pool) keepReasons(p.id, explainPick(p, ctx));
  const scored = pool
    .map((p) => ({ post: p, score: scorePost(p, ctx) }))
    .sort((a, b) => b.score - a.score);

  const queue = [...scored];
  const out: T[] = [];

  const available = countKinds(pool);
  const quota: Record<string, number> = {};
  for (const [kind, share] of Object.entries(FORMAT_FLOORS)) {
    quota[kind] = Math.min(Math.floor(FLOOR_WINDOW * share), available[kind] || 0);
  }

  const owedTotal = { ...quota };

  while (queue.length) {
    const placed = out.length;
    const inWindow = placed < FLOOR_WINDOW;

    // Meet floors progressively rather than at the end of the window, which would cluster formats.
    let behind: string[] = [];
    if (inWindow) {
      const elapsed = (placed + 1) / FLOOR_WINDOW;
      behind = Object.keys(quota).filter((kind) => {
        const target = Math.ceil(owedTotal[kind] * elapsed);
        const done = owedTotal[kind] - quota[kind];
        return quota[kind] > 0 && done < target;
      });
    }

    const pick = (pred: (p: T) => boolean) => queue.findIndex((c) => pred(c.post));
    let idx = -1;
    // Constraints relax in order: format quota, format runs, then author/borderline spacing.
    if (behind.length) idx = pick((p) => behind.includes(p.kind) && fitsDiversity(p, out));
    if (idx === -1) idx = pick((p) => fitsDiversity(p, out));
    if (idx === -1 && behind.length) idx = pick((p) => behind.includes(p.kind) && fitsSpacing(p, out));
    if (idx === -1) idx = pick((p) => fitsSpacing(p, out));
    if (idx === -1) idx = 0;

    const chosen = queue.splice(idx, 1)[0].post;
    if (quota[chosen.kind] > 0) quota[chosen.kind] -= 1;
    out.push(chosen);
  }

  // Record served position for the position-bias correction.
  return out.map((p, i) => ({ ...p, servedRank: i }));
}

function countKinds(posts: RankedPost[]): Record<string, number> {
  return posts.reduce<Record<string, number>>((acc, p) => {
    acc[p.kind] = (acc[p.kind] || 0) + 1;
    return acc;
  }, {});
}

function fitsDiversity(post: RankedPost, out: RankedPost[]): boolean {
  const lastKinds = out.slice(-MAX_RUN_PER_KIND).map((p) => p.kind);
  const sameKindRun =
    lastKinds.length === MAX_RUN_PER_KIND && lastKinds.every((k) => k === post.kind);
  return !sameKindRun && fitsSpacing(post, out);
}

function fitsSpacing(post: RankedPost, out: RankedPost[]): boolean {
  const recentAuthors = out.slice(-AUTHOR_WINDOW).filter((p) => p.authorId === post.authorId);
  if (recentAuthors.length >= MAX_PER_AUTHOR_IN_WINDOW) return false;

  return !borderline(post) || !out.slice(-BORDERLINE_GAP).some(borderline);
}
