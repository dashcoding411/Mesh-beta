import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";

import { auth, releaseAppCheck } from "@/firebase";
import {
  setPresenceHidden, tidyStoryViewers, openWatch, fetchBlocked, fetchMyPrefs, followsMe, setMuted,
  listenNotifications, removeMyReposts, staffRole, loadAppealAllowances, recordActivity, isDeveloped,
  rollSeen, tsMillis,
} from "@/data";
import { finishGoogleDirect, googleReturning, lostSession, noteSignedIn, restoreSession, syncVerifiedToken } from "@/lib/auth";
import { FOUNDER_UID } from "@/lib/badges";
import { CallSession, listenIncomingCalls, callsSupported, refuseCall, ringExpired } from "@/lib/calls";
import { BrickContext, useBrickEngine, useUsageMeter } from "@/lib/hooks/useBrick";
import { usePageTitle } from "@/lib/hooks/usePageTitle";
import { primeCard } from "@/lib/profileCache";
import { syncPush } from "@/lib/push";
import { useLocation, resolve, navigate, afterAuthPath } from "@/lib/router";
import { justAgeLocked } from "@/lib/safety/ageLock";
import { isVerifiedUser } from "@/lib/safety/verified";
import { checkSignIn } from "@/lib/signedInAtOnce";
import { clearSnapshots, readSnapshot, saveSnapshot } from "@/lib/snapshot";
import { useTimeMeter } from "@/lib/timeMeter";

import { Splash } from "@/components/ui/LogoMark";
import { ErrorState, Loading } from "@/components/ui/States";
import { useToast } from "@/components/ui/toast-context";
import { ExternalLinkDialog } from "@/components/ui/ExternalLink";
import LockScreen from "@/features/brick/LockScreen";
import UploadStatus from "@/features/composer/UploadStatus";
import { JoinDialog } from "@/features/auth/JoinPrompt";
import SuspensionBanner from "@/features/moderation/SuspensionBanner";
import NotificationBanner from "@/features/notifications/NotificationBanner";
import { rollBeingJoined } from "@/features/rolls/joining";
import { refreshMyRolls } from "@/features/rolls/myRolls";
import RollReady from "@/features/rolls/RollReady";
import { useSavingShots } from "@/features/rolls/useSavingShots";
import StoryOpener from "@/features/stories/StoryOpener";

import BottomNav from "./shell/BottomNav";
import HomeDrawer from "./shell/HomeDrawer";
import HomeHeader from "./shell/HomeHeader";
import { ShellContext } from "./shell/ShellContext";
import Sidebar from "./shell/Sidebar";
import ErrorBoundary from "./ErrorBoundary";
import { hadAccountHere, welcomeNow } from "./firstVisit";
import { useInbox } from "./inbox";
import { preloadWhenIdle } from "./lazyPage";
import LockedOverlay from "./LockedOverlay";
import OfflineBanner from "./OfflineBanner";
import PageContent from "./PageContent";
import { lockSectionOf, sectionTitle } from "./pageMeta";
import {
  AgeGate, AuthPage, CallScreen, Circles, Composer, FlicksHome, IncomingCall, InterestsDialog, Messages, News,
  Notifications, PostViewer, Profile, Rolls, Search, Tour, UserProfile, VerifyContact, Watch, WelcomeLazy, WhatsOn,
} from "./pages";
import { holdReload } from "./reload";
import { ACCOUNT_COPY_MS, NEEDS_CONTACT, followingFor, ownProfile } from "./session";
import Shortcuts from "./Shortcuts";
import StorageNotice from "./StorageNotice";
import UpdateBanner from "./UpdateBanner";
import { useScrollMemory } from "./useScrollMemory";

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [signedOutWhy, setSignedOutWhy] = useState(""); // a code, when signed out without choosing to
  // Read before finishGoogleDirect clears the address bar.
  const [finishingSignIn] = useState(googleReturning);
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [unreachable, setUnreachable] = useState(false); // signed in, but the account couldn't be read
  const [following, setFollowing] = useState(new Set());
  const [blocked, setBlocked] = useState(new Set());
  const [interests, setInterests] = useState([]);
  const [hiddenWords, setHiddenWords] = useState([]);
  const [hideAi, setHideAi] = useState(false);
  const [hideActive, setHideActive] = useState(false);
  const [tourDone, setTourDone] = useState(null); // from private prefs; null until known
  // First-time signed-out visitors see the welcome page at / until they choose to look around.
  const [welcomed, setWelcomed] = useState(() => { try { return !!localStorage.getItem("mesh:welcomed"); } catch { return true; } });
  // Read now: finding nobody signed in clears the note (lostSession).
  const [hadAccount] = useState(hadAccountHere);
  // The welcome page itself when its code is already here (main.jsx waits for
  // it on a first visit), so it replaces the copy in the HTML in one step.
  const [Welcome] = useState(() => welcomeNow() || WelcomeLazy);
  const [muted, setMutedSet] = useState(() => new Set());
  const [interestsDialog, setInterestsDialog] = useState(null); // null | "first" | "edit"
  const [incoming, setIncoming] = useState([]);
  const [call, setCall] = useState(null);
  const toast = useToast();
  const [composer, setComposer] = useState(null); // null | { kind?, groupId?, group? }
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [feedKey, setFeedKey] = useState(0);
  const loc = useLocation();

  useEffect(() => {
    let unsub = () => {};
    let cancelled = false;
    let initial = true;
    const applyAccount = (a) => {
      setProfile(a.profile);
      setFollowing(new Set(a.following));
      setBlocked(new Set(a.blocked));
      setInterests(a.prefs.interests || []);
      setHiddenWords(a.prefs.hiddenWords || []);
      setHideAi(!!a.prefs.hideAi);
      setHideActive(!!a.prefs.hideActive);
      setTourDone(!!a.prefs.tourDone);
      setMutedSet(new Set(a.prefs.muted || []));
    };
    // Back from Google with a token (M.A.T.H): sign in before reading who's
    // signed in, so Mesh opens signed in rather than reloading after.
    restoreSession().catch(() => {}).then(() => finishGoogleDirect()).catch(() => {}).then(() => {
      if (cancelled) return;
      unsub = onAuthStateChanged(auth, async (u) => {
        // Signing in or out after load starts a fresh page, so no feed,
        // cache or listener carries over between visitor and account.
        if (!initial) {
          // An under-16 sign-up that just ended goes back to say why; everyone else goes Home.
          if (!u) { clearSnapshots(); return window.location.replace(justAgeLocked() ? "/signup" : "/"); }
          noteSignedIn(u.uid);
          if (await ownProfile(u.uid) !== null) return window.location.replace(afterAuthPath());
          // Signed in without a profile: sign-up continues.
          setProfile(null);
          setUser(u);
          return;
        }
        initial = false;
        setUser(u);
        if (!u) {
          // Nobody's signed in: no copy of an account stays on this device,
          // and someone signed out without choosing to is told why.
          clearSnapshots();
          setSignedOutWhy(lostSession());
          setAuthReady(true);
          return;
        }
        noteSignedIn(u.uid);
        // Mesh has opened signed in without asking whether that's still good
        // (lib/signedInAtOnce.ts), so it asks once things have loaded. If an
        // email has been confirmed since the last visit, the sign-in token
        // is renewed so the rules see it too (lib/auth.js).
        setTimeout(() => { checkSignIn(auth, u).then(() => syncVerifiedToken(u)).catch(() => {}); }, 4000);
        // Open straight away from this device's copy of the account, then
        // bring it up to date. Anything that can't be read keeps the copy.
        const copy = readSnapshot(`me:${u.uid}`, ACCOUNT_COPY_MS);
        if (copy?.profile) { applyAccount(copy); setAuthReady(true); }
        const profileP = ownProfile(u.uid);
        const [p, f, b, prefs] = await Promise.all([
          profileP,
          followingFor(u.uid, copy, profileP),
          fetchBlocked().then((l) => l.map((x) => x.id)).catch(() => null),
          fetchMyPrefs().catch(() => null),
        ]);
        if (cancelled) return;
        applyAccount({
          profile: p === undefined ? copy?.profile ?? null : p,
          following: f ?? copy?.following ?? [],
          blocked: b ?? copy?.blocked ?? [],
          prefs: prefs ?? copy?.prefs ?? { interests: [] },
        });
        setUnreachable(p === undefined && !copy?.profile);
        // Private accounts can't have public reposts (older ones are removed).
        if (p?.isPrivate) removeMyReposts().catch(() => {});
        // Prompt once per account per device.
        let asked = true;
        try { asked = localStorage.getItem(`mesh:asked-interests:${u.uid}`) === "1"; } catch { /* storage blocked */ }
        if (p && prefs && !(prefs.interests || []).length && !asked) setInterestsDialog("first");
        setAuthReady(true);
      });
    });
    return () => { cancelled = true; unsub(); };
  }, []);

  // Keep this device's copy of the account current (see above).
  useEffect(() => {
    if (!authReady || !user || !profile) return;
    saveSnapshot(`me:${user.uid}`, {
      profile, following: [...following], blocked: [...blocked],
      prefs: { interests, hiddenWords, hideAi, hideActive, tourDone, muted: [...muted] },
    });
  }, [authReady, user, profile, following, blocked, interests, hiddenWords, hideAi, hideActive, tourDone, muted]);
  // Online status stays off this device's writes while it's hidden.
  useEffect(() => { setPresenceHidden(hideActive); }, [hideActive]);

  useEffect(() => {
    if (!signedOutWhy) return;
    toast({
      tone: "info",
      title: "You were signed out",
      body: signedOutWhy === "keep-signed-in-off"
        ? "\"Keep me signed in\" was off, so Mesh signed you out when it closed. Log in again to carry on."
        : `Log in again to carry on. (code: ${signedOutWhy})`,
      action: { label: "Log in", onClick: () => navigate("/login") },
    });
  }, [signedOutWhy, toast]);

  const signedIn = !!(user && profile);
  const guest = authReady && !user;
  // The security check starts a few seconds after Mesh is on screen, for
  // everyone (firebase.js); the sign-in pages start it as they open.
  useEffect(() => {
    if (!authReady) return undefined;
    const t = setTimeout(releaseAppCheck, 3000);
    return () => clearTimeout(t);
  }, [authReady]);
  // Staff accounts are work accounts: Home is the moderation queue, there are
  // no feeds, Messages or discovery, and they don't post, like, follow or
  // message. The founder's own account is a personal one.
  const [role, setRole] = useState(null);
  useEffect(() => {
    let live = true;
    if (signedIn) staffRole().then((r) => { if (live) setRole(r); }).catch(() => {});
    return () => { live = false; };
  }, [signedIn]);
  const workAccount = signedIn && !!role && user.uid !== FOUNDER_UID;
  const [joinReason, setJoinReason] = useState(null);
  /**
   * Returns true (and explains) when the viewer can't do `reason`: signed-out
   * visitors need an account, and work accounts only moderate.
   */
  const [verifyReason, setVerifyReason] = useState(null);
  const needsAccount = useCallback((reason) => {
    if (workAccount) {
      toast({ title: "Work accounts only moderate", body: `Use your personal account to ${reason}.` });
      return true;
    }
    if (guest) {
      setJoinReason(reason);
      return true;
    }
    // Posting, messaging and following need a confirmed email or phone (the rules).
    if (NEEDS_CONTACT.has(reason) && !isVerifiedUser(auth.currentUser)) {
      setVerifyReason(reason);
      return true;
    }
    return false;
  }, [guest, workAccount, toast]);
  // Keep the viewer's own card current in the profile cache.
  useEffect(() => { if (user && profile) primeCard(user.uid, profile); }, [user, profile]);
  const inbox = useInbox(following, signedIn);
  const brick = useBrickEngine(signedIn);

  // Tapping a notification while Mesh is open moves here instead of reloading.
  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.serviceWorker) return undefined;
    const onMessage = (e) => {
      if (e.data?.type !== "mesh:open") return;
      try { const u = new URL(e.data.url); if (u.origin === window.location.origin) navigate(u.pathname + u.search); } catch { /* ignore */ }
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);

  // Keep this device's notification subscription current, and quiet while an
  // instant brick runs (messages and calls still come through).
  const brickUntil = Math.max(brick.policy?.self?.until || 0, brick.policy?.parent?.until || 0);
  useEffect(() => {
    if (signedIn && brick.loaded) syncPush({ quietUntil: brickUntil > Date.now() ? brickUntil : 0 }).catch(() => {});
  }, [signedIn, brick.loaded, brickUntil]);

  const [notices, setNotices] = useState(null);
  useEffect(() => {
    if (!signedIn) return undefined;
    return listenNotifications(setNotices);
  }, [signedIn]);
  // What this account has won on appeal can be posted; refreshed when a decision arrives.
  const appealDecisions = (notices || []).filter((n) => n.type === "appeal").length;
  useEffect(() => { if (signedIn) loadAppealAllowances().catch(() => {}); }, [signedIn, appealDecisions]);
  const noticesUnread = useMemo(() => (notices || []).filter((n) => !n.read && !muted.has(n.actorId) && !blocked.has(n.actorId)).length, [notices, muted, blocked]);

  const callUid = signedIn ? user.uid : null;
  useEffect(() => { if (callUid && callsSupported()) return listenIncomingCalls(callUid, setIncoming); }, [callUid]);
  // Expire rings whose caller vanished without updating the doc.
  useEffect(() => {
    if (!incoming.length) return;
    const t = setInterval(() => setIncoming((l) => l.filter((c) => !ringExpired(c))), 5000);
    return () => clearInterval(t);
  }, [incoming.length]);
  // Auto-reject other incoming calls as busy; the listener then drops them.
  useEffect(() => {
    if (!call || call.state === "ended") return;
    incoming.filter((c) => c.id !== call.signal.id).forEach((c) => refuseCall(c.id, "busy"));
  }, [call, incoming]);
  // End the call on page unload.
  useEffect(() => {
    if (!call) return;
    const bye = () => { call.hangUp(); };
    window.addEventListener("pagehide", bye);
    return () => window.removeEventListener("pagehide", bye);
  }, [call]);

  const startCall = useCallback(async (chat, video) => {
    if (!callsSupported()) return toast({ tone: "error", title: "This browser can't make calls" });
    if (call) return;
    const other = chat.members.find((m) => m !== user?.uid);
    // Check eligibility before prompting for camera/mic.
    if (!(await followsMe(other))) {
      return toast({ tone: "info", title: "You can only call people who follow you",
        body: "It stops strangers ringing people. Send a message instead." });
    }
    const session = new CallSession({
      chatId: chat.id, video,
      peer: { id: other, username: chat.memberNames?.[other] || "?" },
      self: { id: user.uid, username: profile?.username || "", photoURL: profile?.photoURL || "" },
    });
    setCall(session);
    try { await session.start(); }
    catch (err) {
      if (session.state === "ended" && session.endedReason === "cancelled") return;
      console.error(err);
      // Release devices before surfacing the error.
      session.finish("failed").catch(() => {});
      setCall(null);
      if (err?.code === "permission-denied") {
        return toast({ tone: "info", title: "You can only call people who follow you",
          body: "It stops strangers ringing people. Send a message instead." });
      }
      const denied = err?.name === "NotAllowedError";
      toast({ tone: "error", title: denied ? "Mesh needs your microphone" : err?.name === "NotFoundError" ? "No microphone found" : "Couldn't start the call",
        body: denied ? "Allow access in your browser's site settings, then try again." : undefined });
    }
  }, [call, user, profile, toast]);

  const answer = async (inc) => {
    const session = new CallSession({ chatId: inc.chatId, video: inc.video, incoming: inc, peer: { id: inc.callerId, username: inc.callerName, photoURL: inc.callerPhoto } });
    setIncoming((l) => l.filter((c) => c.id !== inc.id));
    setCall(session);
    try { await session.answer(); }
    catch (err) {
      console.error(err);
      await session.finish("failed");
      setCall(null);
      toast({ tone: "error", title: err?.name === "NotAllowedError" ? "Mesh needs your microphone to answer" : "Couldn't answer the call",
        body: err?.name === "NotAllowedError" ? "Allow access in your browser's site settings." : undefined });
    }
  };
  const decline = async (inc) => {
    setIncoming((l) => l.filter((c) => c.id !== inc.id));
    await refuseCall(inc.id, "declined");
  };
  const openComposer = useCallback((opts = {}) => {
    if (!needsAccount("post")) setComposer(opts);
  }, [needsAccount]);
  const openDrawer = useCallback(() => setDrawerOpen(true), []);

  const openInterests = useCallback(() => setInterestsDialog("edit"), []);
  const saveMute = useCallback(async (person, on) => {
    await setMuted(person.id, on);
    setMutedSet((prev) => { const n = new Set(prev); if (on) n.add(person.id); else n.delete(person.id); return n; });
  }, []);
  const toggleMute = useCallback(async (person, on) => {
    try {
      await saveMute(person, on);
      toast(on
        ? { title: `Muted @${person.username}`, body: "Their posts, stories and comments won't show for you. They aren't told.",
            action: { label: "Undo", onClick: () => saveMute(person, false).catch(() => toast({ tone: "error", title: "Couldn't unmute" })) } }
        : { title: `Unmuted @${person.username}` });
    } catch {
      toast({ tone: "error", title: on ? "Couldn't mute" : "Couldn't unmute", body: "Check your connection and try again." });
    }
  }, [saveMute, toast]);
  const hiddenAuthors = useMemo(() => new Set([...blocked, ...muted]), [blocked, muted]);

  // Rolls: an orange dot while one of yours is shooting, and "your roll has
  // developed" the first time you're back after it develops. Checked on
  // sign-in, when Mesh comes back to the front, on leaving a roll, and every
  // ten minutes.
  const [rollSignal, setRollSignal] = useState({ dot: null, fresh: null });
  const onRolls = loc.path.startsWith("/rolls");
  useEffect(() => {
    if (!signedIn) return undefined;
    let live = true;
    const check = () => refreshMyRolls().then((list) => {
      if (!live) return;
      const now = Date.now();
      const fresh = list.find((r) => isDeveloped(r, now) && now - tsMillis(r.developAt) < 3 * 86400000 && !rollSeen(r.id) && (r.photoCount || 0) > 0) || null;
      setRollSignal({ dot: fresh ? "new" : list.some((r) => !isDeveloped(r, now)) ? "live" : null, fresh });
    }).catch(() => {});
    check();
    const onVisible = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVisible);
    const t = setInterval(check, 10 * 60000);
    return () => { live = false; document.removeEventListener("visibilitychange", onVisible); clearInterval(t); };
  }, [signedIn, onRolls]);

  // Roll shots save in the background, wherever in Mesh you are.
  useSavingShots(signedIn);
  // Someone who signed in from a roll's invite goes back to it.
  useEffect(() => {
    const id = signedIn && rollBeingJoined();
    if (id) navigate(`/rolls/${encodeURIComponent(id)}`, { replace: true });
  }, [signedIn]);
  // Mesh doesn't reload itself in the middle of a call or a post.
  const busyNow = !!call || !!composer;
  useEffect(() => (busyNow ? holdReload() : undefined), [busyNow]);

  const shell = useMemo(() => ({
    profile, setProfile, following, setFollowing, blocked, setBlocked, inbox, openComposer, openDrawer, feedKey, role, workAccount,
    interests, setInterests, openInterests, startCall, inCall: !!call, hiddenWords, setHiddenWords, hideAi, setHideAi, hideActive, setHideActive,
    muted, toggleMute, hiddenAuthors, notices, noticesUnread, guest, needsAccount, rollsDot: rollSignal.dot,
  }), [profile, following, blocked, inbox, openComposer, openDrawer, feedKey, role, workAccount, interests, openInterests, startCall, call, hiddenWords, hideAi, hideActive,
    muted, toggleMute, hiddenAuthors, notices, noticesUnread, guest, needsAccount, rollSignal.dot]);

  const { page, overlay, bgQuery } = resolve(loc);
  usePageTitle(sectionTitle(page, overlay ? bgQuery : loc.query), 0);
  // Already signed in on /login or /signup.
  const onAuthPage = page.tab === "auth";
  useEffect(() => { if (signedIn && onAuthPage) navigate(afterAuthPath(), { replace: true }); }, [signedIn, onAuthPage]);
  // Arriving anywhere else first (a shared post, a gathering, the news) counts as looking around.
  const browsingElsewhere = guest && !welcomed && !onAuthPage && page.tab !== "welcome" && page.view !== "legal"
    && !(page.tab === "home" && page.section === "foryou" && !overlay);
  if (browsingElsewhere) setWelcomed(true);
  useEffect(() => {
    if (!welcomed) return;
    try { localStorage.setItem("mesh:welcomed", "1"); } catch { /* storage blocked */ }
  }, [welcomed]);
  const lockSection = lockSectionOf(page);
  // Meter usage for capped sections (the player counts as Flicks).
  useUsageMeter(brick, overlay ? (overlay.overlay === "watch" ? "flicks" : overlay.overlay === "post" ? "feed" : null) : lockSection);
  useTimeMeter(signedIn ? user.uid : null);
  const joinedAt = profile?.createdAt;
  useEffect(() => { if (signedIn) recordActivity({ createdAt: joinedAt }).catch(() => {}); }, [signedIn, joinedAt]);
  // Viewer lists on your own stories go once they're 48 hours old.
  useEffect(() => { if (signedIn) tidyStoryViewers().catch(() => {}); }, [signedIn]);
  // The main sections download in the background once Mesh is idle, so
  // opening one is instant instead of a blank moment.
  useEffect(() => {
    if (!authReady || workAccount) return undefined;
    return preloadWhenIdle(signedIn
      ? [Search, News, Circles, Messages, FlicksHome, Notifications, Profile, Rolls]
      : [Search, News, Circles, FlicksHome, WhatsOn]);
  }, [authReady, signedIn, workAccount]);
  // List pages keep their place when you come back to them.
  const placeKey = page.tab === "home" && !page.id && !page.gatheringId && !overlay ? `${loc.path}?${loc.query}` : null;
  useScrollMemory(placeKey);

  const firstVisitPage = !welcomed && page.tab === "home" && page.section === "foryou" && !page.notFound && !overlay;
  const welcomePage = () => {
    const browse = () => {
      setWelcomed(true);
      if (page.tab === "welcome") navigate("/");
    };
    return (
      <Suspense fallback={<Splash />}>
        <Welcome signedIn={signedIn} onBrowse={browse} />
        {/* Held back while the intro is up, where it would cover half of it:
            nothing optional loads until someone has chosen, and it asks on
            the next page they open. */}
        <StorageNotice ask={false} onReadMore={() => navigate("/legal/cookies")} />
      </Suspense>
    );
  };

  if (!authReady) {
    // Someone new sees the welcome page at once: it's the same for anyone who
    // isn't signed in, so it doesn't wait to learn who is (app/firstVisit.js).
    if (!hadAccount && !finishingSignIn && (page.tab === "welcome" || firstVisitPage)) return welcomePage();
    return (
      <Splash label={finishingSignIn ? "Finishing sign-in" : "Loading Mesh"}>
        {finishingSignIn && <p className="text-callout text-fg-muted">Finishing sign-in with Google…</p>}
      </Splash>
    );
  }

  // Both are the same element, so an email sign-up keeps its state when the
  // account is created and the profile is still to come.
  const enter = () => window.location.replace(afterAuthPath());
  if (user && !profile && unreachable) {
    return (
      <div className="flex h-dvh items-center justify-center px-6">
        <ErrorState title="Couldn't reach Mesh" body="Check your connection, then try again." onRetry={() => window.location.reload()} />
      </div>
    );
  }
  if (user && !profile) return <Suspense fallback={<Splash />}><AuthPage pendingUser={user} onCreated={enter} /></Suspense>;
  // 16 and over only: accounts without a birth year are asked, and under-16s
  // can only download their data or delete the account.
  const ageYears = profile?.birthYear > 0 ? new Date().getFullYear() - profile.birthYear : null;
  if (user && profile && !profile.ageUnknown && (ageYears === null || ageYears < 16)) {
    return (
      <Suspense fallback={null}>
        <AgeGate profile={profile} onBirthYear={(y) => setProfile((p) => ({ ...p, birthYear: y }))} />
      </Suspense>
    );
  }
  if (guest && onAuthPage) return <Suspense fallback={<Splash />}><AuthPage initialMode={page.mode} onCreated={enter} /></Suspense>;
  if (onAuthPage) return null;

  if (page.tab === "welcome" || (guest && firstVisitPage)) return welcomePage();

  const query = overlay ? bgQuery : loc.query;
  const immersive = page.tab === "home" && page.section === "flicks" && !!page.id && !overlay;

  let content = <PageContent page={page} query={query} feedKey={feedKey} guest={guest} workAccount={workAccount} />;

  // Locked sections render the lock screen (the rules also refuse the reads).
  const locked = lockSection ? brick.state(lockSection) : null;
  if (locked) {
    content = (
      <>
        <HomeHeader section={page.section} />
        <LockScreen section={lockSection} lock={locked} opensAt={brick.opensAt(lockSection)} now={brick.now}
          parentName={brick.policy?.parent?.parentName} />
      </>
    );
  }
  const overlayLock = overlay?.overlay === "watch" ? brick.state("flicks") : overlay?.overlay === "post" ? brick.state("feed") : null;

  return (
    <ShellContext.Provider value={shell}>
    <BrickContext.Provider value={brick}>
      <div className="flex h-dvh flex-col md:flex-row">
        <a href="#mesh-main" className="skip-link">Skip to content</a>

        <Sidebar page={page} profile={profile} work={workAccount} unread={inbox.unreadCount} notifications={noticesUnread} onCreate={() => openComposer()} />

        <main id="mesh-main" tabIndex={-1} className="relative flex min-h-0 min-w-0 flex-1 flex-col outline-none">
          <OfflineBanner />
          <UpdateBanner />
          <SuspensionBanner profile={profile} />
          {/* A page that crashes says so here, and the menus keep working. */}
          <ErrorBoundary page resetKey={loc.path}>
            {/* If a page's code is still downloading, its header stays up. */}
            <Suspense fallback={page.tab === "home" && !page.id && !page.gatheringId
              ? <><HomeHeader section={page.section} /><Loading label="Loading" /></>
              : <Loading label="Loading" />}>
              {content}
            </Suspense>
          </ErrorBoundary>
        </main>

        <BottomNav page={page} profile={profile} work={workAccount} unread={inbox.unreadCount} immersive={immersive} />

        {/* Overlays render over the current page, so a null fallback avoids flashing it. */}
        <Suspense fallback={null}>
        {/* One instance: swapping /u/<uid> for /@handle mustn't remount it. Each account remounts inside. */}
        {overlay?.overlay === "user" && <UserProfile uid={overlay.id} handle={overlay.handle} />}
        {overlayLock ? (
          <LockedOverlay section={overlay.overlay === "watch" ? "flicks" : "feed"} lock={overlayLock} brick={brick} />
        ) : (
          <>
            {overlay?.overlay === "post" && <PostViewer key={overlay.id} postId={overlay.id} />}
            {overlay?.overlay === "watch" && <Watch key={overlay.id} postId={overlay.id} />}
          </>
        )}

        {drawerOpen && (
          <HomeDrawer page={page} profile={profile} work={workAccount} unread={inbox.unreadCount} notifications={noticesUnread}
            onCreate={() => openComposer()} onClose={() => setDrawerOpen(false)} />
        )}

        {composer && (
          <Composer {...composer} profile={profile} onClose={() => setComposer(null)}
            onPosted={(post) => {
              setComposer(null);
              setFeedKey((k) => k + 1);
              if (composer.groupId) return;
              if (post.kind === "video") return openWatch(post.id);
              navigate(post.kind === "short" ? `/flicks/${post.id}` : "/");
            }} />
        )}

        {signedIn && <UploadStatus />}
        {joinReason && <JoinDialog reason={joinReason} onClose={() => setJoinReason(null)} />}
        {verifyReason && <Suspense fallback={null}><VerifyContact reason={verifyReason} onClose={() => setVerifyReason(null)} /></Suspense>}
        {signedIn && (
          <NotificationBanner notices={notices} hidden={hiddenAuthors}
            onNotificationsPage={page.tab === "home" && page.section === "notifications"} />
        )}
        {/* Not over a roll: on a phone it covers the buttons to join and shoot. */}
        <StorageNotice ask={!onRolls} onReadMore={() => navigate("/legal/cookies")} />
        {signedIn && rollSignal.fresh && !onRolls && (
          <RollReady key={rollSignal.fresh.id} roll={rollSignal.fresh} onDone={() => setRollSignal((s) => ({ ...s, fresh: null }))} />
        )}
        {((signedIn && !workAccount) || guest) && (
          <Suspense fallback={null}>
            <Tour uid={user?.uid} guest={guest} profile={profile} prefsDone={tourDone} onSeen={() => setTourDone(true)}
              ready={page.tab === "home" && page.section === "foryou" && !overlay && !composer && !drawerOpen && !interestsDialog && !joinReason} />
          </Suspense>
        )}
        <Shortcuts onCreate={openComposer} />
        <ExternalLinkDialog />
        <StoryOpener />

        {/* Not over a roll: someone who's just joined one is there to shoot. */}
        {interestsDialog && !workAccount && !(interestsDialog === "first" && onRolls) && (
          <InterestsDialog initial={interests} firstRun={interestsDialog === "first"}
            onClose={() => {
              try { localStorage.setItem(`mesh:asked-interests:${user.uid}`, "1"); } catch { /* storage blocked */ }
              setInterestsDialog(null);
            }}
            onSaved={(list) => {
              try { localStorage.setItem(`mesh:asked-interests:${user.uid}`, "1"); } catch { /* storage blocked */ }
              setInterests(list);
              setInterestsDialog(null);
              setFeedKey((k) => k + 1);
            }} />
        )}

        {!call && incoming[0] && (
          <IncomingCall call={incoming[0]} onAnswer={() => answer(incoming[0])} onDecline={() => decline(incoming[0])} />
        )}
        {call && <CallScreen session={call} onClose={() => setCall(null)} />}
        </Suspense>
      </div>
    </BrickContext.Provider>
    </ShellContext.Provider>
  );
}
