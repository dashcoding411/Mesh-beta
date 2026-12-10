import { accountOnly } from "./pageMeta";
import {
  AdsManager, BrickSettings, Circles, Flicks, FlicksHome, GatheringPage, Help, HowMeshWorks, Leaderboard, Legal,
  Messages, Moderation, News, NotFound, Notifications, ParentalControls, Profile, PublicGathering, Rolls, Search,
  Settings, StaffStats, StoryArchive, WeekRecap, WhatsOn,
} from "./pages";
import { JoinPage } from "@/features/auth/JoinPrompt";
import HomeFeed from "@/features/feed/HomeFeed";
import { EmptyState } from "@/components/ui/States";

/**
 * The page for an address (`page`, from lib/router.js), given who's looking:
 * a signed-out visitor gets a join page for account-only pages, and a staff
 * work account gets the moderation queue in place of feeds and Messages.
 * `feedKey` changes after posting, to load feeds afresh.
 */
export default function PageContent({ page, query, feedKey, guest, workAccount }) {
  let content;
  const joinFor = guest ? accountOnly(page) : null;
  if (joinFor) {
    content = <JoinPage {...joinFor} />;
  } else if (page.tab === "home") {
    switch (page.section) {
      case "flicks":
        content = page.id ? <Flicks key={`flicks-${page.id}-${feedKey}`} startId={page.id} /> : <FlicksHome key={`flicks-${feedKey}`} />;
        break;
      case "news": content = <News storyId={page.id} view={page.view} />; break;
      case "circles":
        content = page.gatheringId
          ? guest ? <PublicGathering eventId={page.gatheringId} /> : <GatheringPage key={`g-${page.gatheringId}-${feedKey}`} eventId={page.gatheringId} />
          : <Circles key={`circles-${feedKey}`} circleId={page.id} view={query.get("view")} />;
        break;
      case "search": content = <Search initialQuery={query.get("q") || ""} filter={query.get("type") || "top"} />; break;
      case "notifications": content = <Notifications />; break;
      case "leaderboard": content = <Leaderboard groupId={page.groupId} />; break;
      case "whatson": content = <WhatsOn />; break;
      case "help": content = <Help key={page.id || "home"} guideId={page.id} />; break;
      case "how": content = <HowMeshWorks />; break;
      case "rolls": content = <Rolls rollId={page.id} />; break;
      default: content = <HomeFeed key={`home-${feedKey}`} />;
    }
  } else if (page.tab === "messages") {
    content = <Messages chatId={page.id} />;
  } else if (page.view === "settings") {
    content = <Settings />;
  } else if (page.view === "brick") {
    content = <BrickSettings />;
  } else if (page.view === "moderation") {
    content = <Moderation />;
  } else if (page.view === "archive") {
    content = <StoryArchive />;
  } else if (page.view === "ads") {
    content = <AdsManager />;
  } else if (page.view === "family") {
    content = <ParentalControls />;
  } else if (page.view === "week") {
    content = <WeekRecap />;
  } else if (page.view === "stats") {
    content = <StaffStats />;
  } else if (page.view === "legal") {
    content = <Legal key={page.doc} doc={page.doc} />;
  } else {
    content = <Profile key={page.profileTab || "profile"} initialTab={page.profileTab} />;
  }
  // Work accounts get the queue in place of feeds, Messages and discovery;
  // anything opened from a report (a post, profile, circle, gathering or
  // story) still shows.
  if (workAccount && (page.tab === "messages" || (page.tab === "home" && (
    ["foryou", "flicks", "leaderboard", "whatson", "rolls"].includes(page.section)
    || (page.section === "news" && !page.id && !page.view)
    || (page.section === "circles" && !page.id && !page.gatheringId))))) {
    content = page.section === "rolls" && page.id ? (
      <div className="flex flex-1 items-center justify-center px-6">
        <EmptyState title="This is a work account" body="Work accounts only moderate. Log in with your own account to join this roll." />
      </div>
    ) : <Moderation />;
  }
  if (page.notFound) content = <NotFound />;
  return content;
}
