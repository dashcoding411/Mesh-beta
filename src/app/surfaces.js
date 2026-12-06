import {
  Clapperboard, Newspaper, Blend, Search,
  House, MessageCircle, UserRound, Bell, Trophy, CalendarDays, Aperture, LifeBuoy, Info,
} from "lucide-react";

// Product surfaces. Format names are Mesh's own: Stills (photos), Strands
// (text), Flicks (video), Circles (communities).

export const TABS = [
  { id: "home", path: "/", label: "Home", icon: House },
  { id: "messages", path: "/messages", label: "Messages", icon: MessageCircle },
  { id: "account", path: "/account", label: "Account", icon: UserRound },
];

const ALL = {
  search: { id: "search", path: "/search", label: "Search", icon: Search },
  // Home ("foryou" is its old name): the people you follow, newest first.
  foryou: { id: "foryou", path: "/", label: "Home", icon: House },
  flicks: { id: "flicks", path: "/flicks", label: "Flicks", icon: Clapperboard },
  circles: { id: "circles", path: "/circles", label: "Circles", icon: Blend },
  news: { id: "news", path: "/news", label: "News", icon: Newspaper },
  notifications: { id: "notifications", path: "/notifications", label: "Notifications", icon: Bell },
  leaderboard: { id: "leaderboard", path: "/leaderboard", label: "Leaderboard", icon: Trophy },
  whatson: { id: "whatson", path: "/whats-on", label: "What's on", icon: CalendarDays },
  rolls: { id: "rolls", path: "/rolls", label: "Rolls", icon: Aperture },
  help: { id: "help", path: "/help", label: "Help", icon: LifeBuoy },
  how: { id: "how", path: "/how-mesh-works", label: "How Mesh works", icon: Info },
};

export const sectionById = (id) => ALL[id] || ALL.foryou;

/** Sidebar item for a section. */
export const sidebarSection = (id) => (id === "whatson" ? "circles" : id);
