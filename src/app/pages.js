// Every page and overlay is its own file, downloaded the first time it's
// needed (route-level code splitting): only the shell and the home feed are
// in the first download. Pages made with lazyPage can also be fetched ahead
// (preload), which App does for the main sections while Mesh is idle.
import { lazy } from "react";
import { lazyPage } from "./lazyPage";
import { loadWelcome } from "./firstVisit";

const named = (load, name) => lazyPage(() => load().then((m) => ({ default: m[name] })));
export const Flicks = lazyPage(() => import("@/features/flicks/Flicks"));
export const FlicksHome = lazyPage(() => import("@/features/flicks/FlicksHome"));
export const Search = lazyPage(() => import("@/features/search/Search"));
export const News = lazyPage(() => import("@/features/news/News"));
export const Circles = lazyPage(() => import("@/features/circles/Circles"));
export const GatheringPage = lazyPage(() => import("@/features/gatherings/GatheringPage"));
export const Messages = lazyPage(() => import("@/features/messages/Messages"));
export const Profile = lazyPage(() => import("@/features/profile/Profile"));
export const Settings = lazyPage(() => import("@/features/settings/Settings"));
export const BrickSettings = lazyPage(() => import("@/features/brick/BrickSettings"));
export const Notifications = lazyPage(() => import("@/features/notifications/Notifications"));
export const Leaderboard = lazyPage(() => import("@/features/brick/Leaderboard"));
export const PublicGathering = lazyPage(() => import("@/features/gatherings/PublicGathering"));
export const Legal = lazyPage(() => import("@/features/help/Legal"));
export const Moderation = lazyPage(() => import("@/features/moderation/Moderation"));
export const StoryArchive = lazyPage(() => import("@/features/stories/StoryArchive"));
export const AdsManager = lazyPage(() => import("@/features/ads/AdsManager"));
export const AgeGate = lazy(() => import("@/features/auth/AgeGate"));
export const ParentalControls = lazyPage(() => import("@/features/settings/ParentalControls"));
export const NotFound = lazyPage(() => import("./NotFound"));

export const VerifyContact = lazy(() => import("@/features/auth/VerifyContact"));
export const WelcomeLazy = lazy(loadWelcome);
export const WhatsOn = lazyPage(() => import("@/features/gatherings/WhatsOn"));
export const Help = lazyPage(() => import("@/features/help/Help"));
export const HowMeshWorks = lazyPage(() => import("@/features/help/HowMeshWorks"));
export const WeekRecap = lazyPage(() => import("@/features/settings/WeekRecap"));
export const StaffStats = lazyPage(() => import("@/features/moderation/StaffStats"));
export const Rolls = lazyPage(() => import("@/features/rolls/Rolls"));
export const UserProfile = lazyPage(() => import("@/features/profile/UserProfile"));
export const PostViewer = lazyPage(() => import("@/features/posts/PostViewer"));
export const Watch = lazyPage(() => import("@/features/flicks/Watch"));
export const Composer = lazyPage(() => import("@/features/composer/Composer"));
// Only signed-out visitors and new accounts need these, so they stay out of
// the first download.
export const AuthPage = lazy(() => import("@/features/auth/AuthPage"));
export const Tour = lazy(() => import("@/features/onboarding/Tour"));
export const CallScreen = named(() => import("@/features/messages/CallScreen"), "CallScreen");
export const IncomingCall = named(() => import("@/features/messages/CallScreen"), "IncomingCall");
export const InterestsDialog = named(() => import("@/components/Interests"), "InterestsDialog");
