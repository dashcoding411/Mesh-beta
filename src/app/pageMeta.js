// What each page is called and who can open it.
import { DOCUMENT_TITLES } from "@/legal/titles.js";

const SECTION_TITLES = {
  foryou: null, flicks: "Flicks", news: "News", circles: "Circles", search: "Search",
  notifications: "Notifications", leaderboard: "Leaderboard", whatson: "What's on", rolls: "Rolls", help: "Help", how: "How Mesh works",
};

// Brick-mode section for a page. Messaging, News, notifications, settings and
// gathering details are never locked.
export function lockSectionOf(page) {
  if (page.tab !== "home" || page.gatheringId || page.notFound) return null;
  // News is never locked: like messages and calls, it stays open.
  return { foryou: "feed", search: "feed", circles: "feed", flicks: "flicks" }[page.section] || null;
}

// Pages that belong to an account, and what to tell a signed-out visitor.
export function accountOnly(page) {
  if (page.tab === "messages") return { title: "Messages", body: "Log in to message people and join group chats." };
  if (page.tab === "account" && page.view !== "legal") return { title: "Your account", body: "Log in to see your profile and settings." };
  if (page.tab !== "home") return null;
  if (page.section === "news" && page.view) return { title: "Newsroom", body: "Log in to write and review stories." };
  return {
    notifications: { title: "Notifications", body: "Log in to see likes, replies and follows." },
  }[page.section] || null;
}

export function sectionTitle(page, query) {
  if (page.view === "legal") return DOCUMENT_TITLES[page.doc] || "Policies";
  if (page.tab === "auth") return page.mode === "signup" ? "Sign up" : "Log in";
  if (page.notFound) return "Page not found";
  if (page.tab === "messages") return "Messages";
  if (page.tab === "account") return { settings: "Settings", moderation: "Moderation", brick: "Brick mode", archive: "Story archive", ads: "Ads", family: "Parental controls", week: "Your week", stats: "Stats" }[page.view] || "Your profile";
  if (page.section === "search" && query?.get("q")) return `${query.get("q").slice(0, 40)} · Search`;
  if (page.section === "circles" && page.gatheringId) return "Gatherings";
  return SECTION_TITLES[page.section] ?? null;
}
