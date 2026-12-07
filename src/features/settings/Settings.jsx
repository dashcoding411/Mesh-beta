import { lazy, Suspense, useEffect, useState } from "react";
import {
  Activity, Newspaper, BookUser, BookOpen, LifeBuoy, Users, Lock, Mail, Phone, KeyRound, ShieldCheck, FileText, LogOut, Trash2, ChevronRight, CalendarDays, Scale, MessageCircle, MessageSquare, Ban, UserPlus, Sparkles, EyeOff, Gavel, Megaphone, VolumeX, BrickWall, WandSparkles, Compass, Cookie, ChartColumn,
} from "lucide-react";
import { plural } from "@/lib/format";

import { motionReduced } from "@/lib/appearance";

import NotificationSettings from "./NotificationSettings";
import JournalistApply from "@/features/news/JournalistApply";
import { interestById } from "@/lib/interests";
import { auth } from "@/firebase";
import { signOutHere, syncVerifiedToken } from "@/lib/auth";

import { replayTour } from "@/lib/tour";
import { openCookieChoices, optionalItems, useConsent } from "@/lib/consent";
import { clearAllDrafts } from "@/lib/drafts";
import { useBrick } from "@/lib/hooks/useBrick";
import { hasAnyLimit, parentActive } from "@/lib/brick";

// The ad editor, in request mode; loaded when opened.
const AdRequestEditor = lazy(() => import("@/features/ads/AdsManager").then((m) => ({ default: m.AdEditor })));

/** Who parental controls are for, by the account's age. */
function parentalSummary(profile) {
  const age = profile?.birthYear > 0 ? new Date().getFullYear() - profile.birthYear : null;
  if (age === null) return "Set your birth year to use them";
  if (age < 18) return "Link with a parent, if you both agree";
  if (age >= 19) return "Add limits to your teen's account, with their agreement";
  return "For under-18s and their parents";
}

function brickSummary(brick) {
  if (brick.state("")) return "Bricked right now";
  const p = brick.policy;
  if (!p || (!hasAnyLimit(p.self) && !parentActive(p, brick.now))) return "Off";
  return p.pending ? "On, with a change waiting" : "On";
}
import {
  POLICY_VERSION, tsMillis, fetchFollowRequests, fetchBlocked, setHideAi as saveHideAi, setHideActive as saveHideActive, fetchMyApplication, isNewsWriter, fetchMyAdRequests,
} from "@/data";
import Switch from "@/components/ui/Switch";

import Avatar from "@/components/ui/Avatar";

import { navigate } from "@/lib/router";
import { useShell } from "@/app/shell/ShellContext";
import TopBar from "@/app/shell/TopBar";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import Badge from "@/components/ui/Badge";

import { useToast } from "@/components/ui/toast-context";
import { BUSINESS } from "@/legal/business";
import { BUILT } from "@/lib/built";
import { AppearanceGroup, Group, Row, SettingsSearch } from "./SettingsLayout";
import { BirthYearDialog, DataExportRow, DeleteDialog, PasswordDialog, SetPasswordButton, VerifyEmailButton } from "./AccountDialogs";
import { BlockedDialog, HiddenWordsDialog, MutedDialog, PolicyDialog, PrivacyDialog, RequestsDialog } from "./PrivacyDialogs";
const ContactSync = lazy(() => import("@/features/people/ContactSync"));

const PROVIDERS = { password: "Email and password", "google.com": "Google", "apple.com": "Apple", phone: "Phone" };

export default function Settings() {
  const { profile, setProfile, interests, openInterests, hiddenWords, setHiddenWords, hideAi, setHideAi, hideActive, setHideActive, muted, role } = useShell();
  const consent = useConsent();
  const brick = useBrick();
  const [requests, setRequests] = useState(null);
  const [blockedList, setBlockedList] = useState(null);

  const [, setChecked] = useState(0);
  useEffect(() => {
    fetchFollowRequests().then(setRequests).catch(() => setRequests([]));
    fetchBlocked().then(setBlockedList).catch(() => setBlockedList([]));
    // Reload the auth user to pick up emailVerified after the link round-trip.
    if (auth.currentUser && !auth.currentUser.emailVerified) {
      auth.currentUser.reload()
        .then(() => syncVerifiedToken())
        .then(() => setChecked((n) => n + 1)).catch(() => {});
    }
  }, []);
  const user = auth.currentUser;
  const providers = user?.providerData?.map((p) => p.providerId) || [];
  const hasPassword = providers.includes("password");
  // password | birthyear | delete | signout | private | public | messages | comments | requests | blocked | journalist
  const [dialog, setDialog] = useState(() => {
    const open = new URLSearchParams(window.location.search).get("open");
    return open === "journalist" || open === "advertise" ? open : null;
  });
  // Where a journalist application and an ad request are up to, for their rows.
  const [press, setPress] = useState(null);
  const [adReq, setAdReq] = useState(null);
  useEffect(() => {
    let live = true;
    fetchMyAdRequests().then((l) => { if (live) setAdReq(l[0] || null); }).catch(() => {});
    return () => { live = false; };
  }, [dialog]);
  useEffect(() => {
    let live = true;
    Promise.all([isNewsWriter(), fetchMyApplication()])
      .then(([writer, app]) => { if (live) setPress(writer ? "Journalist" : app?.status === "pending" ? "Application sent" : app?.status === "declined" ? "Not approved" : ""); })
      .catch(() => {});
    return () => { live = false; };
  }, [dialog]);

  const accepted = tsMillis(profile?.termsAcceptedAt);
  const outdated = profile?.termsVersion && profile.termsVersion !== POLICY_VERSION;

  const toast = useToast();
  const [query, setQuery] = useState("");
  // Open what a search result points at: a page, a dialog, an action, or a row here.
  const openResult = (item) => {
    setQuery("");
    const go = item.go;
    if (go.path) return navigate(go.path);
    if (go.run === "interests") return openInterests();
    if (go.run === "tour") return replayTour();
    if (go.run === "journalist") return setDialog("journalist");
    if (go.run === "advertise") return setDialog("advertise");
    if (go.run === "cookies") return openCookieChoices();
    if (go.run === "contact") { window.location.href = `mailto:${BUSINESS.supportEmail}`; return undefined; }
    if (go.run === "licenses") { window.open("/licenses.txt", "_blank", "noopener"); return undefined; }
    if (go.dialog && !(go.dialog === "password" && !hasPassword)) return setDialog(go.dialog);
    if (go.scroll) {
      // After the list is back, bring the row into view and flash it.
      setTimeout(() => {
        const el = document.getElementById(`set-${go.scroll}`);
        if (!el) return;
        el.scrollIntoView({ block: "center", behavior: motionReduced() ? "auto" : "smooth" });
        el.classList.remove("settings-flash");
        void el.offsetWidth;
        el.classList.add("settings-flash");
        (el.matches("button") ? el : el.querySelector("button, input, [role=switch], [role=radio]"))?.focus({ preventScroll: true });
      }, 60);
    }
    return undefined;
  };
  const toggleActive = (show) => {
    setHideActive(!show);
    saveHideActive(!show).catch(() => {
      setHideActive(show);
      toast({ tone: "error", title: "Couldn't save that", body: "Check your connection and try again." });
    });
  };
  const toggleAi = (on) => {
    setHideAi(on);
    saveHideAi(on).catch(() => {
      setHideAi(!on);
      toast({ tone: "error", title: "Couldn't save that", body: "Check your connection and try again." });
    });
  };

  return (
    <>
      <TopBar title="Settings" back backTo="/account" />
      <div data-scroll className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[680px] space-y-6 px-4 pb-16 pt-5 md:px-6">
          <header className="hidden md:block">
            <h1 className="text-title-1">Settings</h1>
          </header>
          <SettingsSearch query={query} onQuery={setQuery} onOpen={openResult} staff={!!role} />
          {query.trim() ? null : (<>
          {/* Who you are, then how you use Mesh, who sees you, what you see,
              how it looks, your data, help, and finally leaving. */}
          <button type="button" onClick={() => navigate("/account")}
            className="press flex w-full items-center gap-3 rounded-card border border-line bg-surface p-4 text-left hover:bg-surface-2">
            <Avatar profile={profile} size={52} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-callout font-semibold">{profile?.name || profile?.username}</span>
              <span className="block truncate text-caption text-fg-subtle">@{profile?.username}</span>
            </span>
            <ChevronRight size={18} className="shrink-0 text-fg-subtle" aria-hidden="true" />
          </button>

          <Group title="Account">
            <Row id="email" icon={Mail} label="Email" value={user?.email || "Not set"}
              meta={user?.email ? (user.emailVerified ? <Badge tone="accent">Verified</Badge> : <Badge tone="warning">Not verified</Badge>) : null}
              action={user?.email && !user.emailVerified && <VerifyEmailButton email={user.email} />} />
            <Row id="phone" icon={Phone} label="Phone" value={user?.phoneNumber || "Not set"} />
            <Row id="signin" icon={ShieldCheck} label="Signs in with" value={providers.map((p) => PROVIDERS[p] || p).join(", ") || "None"} />
            <Row id="password" icon={KeyRound} label="Password"
              value={hasPassword ? "••••••••" : "Managed by your sign-in provider"}
              action={hasPassword
                ? <Button size="sm" onClick={() => setDialog("password")}>Change</Button>
                : user?.email && <SetPasswordButton email={user.email} />} />
            <Row id="birthyear" icon={CalendarDays} label="Birth year"
              value={profile?.birthYear > 0 ? String(profile.birthYear) : "Not set"}
              help={profile?.birthYear > 0 ? "Only used for age rules. Never shown." : null}
              action={!(profile?.birthYear > 0) && <Button size="sm" onClick={() => setDialog("birthyear")}>Set</Button>} />
            {!(profile?.birthYear > 0 && new Date().getFullYear() - profile.birthYear < 18) && (
              <Row id="journalist" icon={Newspaper} label="Become a journalist" value={press || null} onClick={() => setDialog("journalist")} />
            )}
            {!(profile?.birthYear > 0 && new Date().getFullYear() - profile.birthYear < 18) && (
              <Row id="advertise" icon={Megaphone} label="Advertise on Mesh"
                value={{ pending: "Request sent", approved: "Approved", declined: "Not approved" }[adReq?.status] || null}
                help={adReq?.status === "declined" && adReq.note ? adReq.note : null}
                onClick={() => setDialog("advertise")} />
            )}
          </Group>

          <NotificationSettings Group={Group} />

          <Group title="Your time">
            <Row icon={BrickWall} label="Brick mode"
              value={brickSummary(brick)}
              onClick={() => navigate("/account/brick")} />
            <Row icon={Users} label="Parental controls"
              value={parentalSummary(profile)}
              onClick={() => navigate("/account/family")} />
            <Row icon={Sparkles} label="Your week on Mesh"
              onClick={() => navigate("/account/week")} />
          </Group>

          <Group title="Privacy">
            <div id="set-private" className="flex min-h-14 items-start gap-3 px-4 py-3">
              <Lock size={20} className="mt-0.5 shrink-0 text-fg-muted" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <label htmlFor="private-switch" className="block text-callout font-medium text-fg">Private account</label>
              </span>
              <Switch id="private-switch" checked={!!profile?.isPrivate}
                onChange={(on) => setDialog(on ? "private" : "public")} />
            </div>
            {profile?.isPrivate && (
              <Row icon={UserPlus} label="Follow requests"
                value={requests === null ? "Loading…" : requests.length ? `${requests.length} waiting` : "None waiting"}
                onClick={() => setDialog("requests")} />
            )}
            <Row icon={MessageCircle} label="Who can message you"
              value={profile?.messagePolicy === "following" ? "Only people you follow" : "Everyone"}
              onClick={() => setDialog("messages")} />
            <Row icon={MessageSquare} label="Who can comment on your posts"
              value={{ following: "Only people you follow", off: "No one" }[profile?.commentPolicy] || "Everyone"}
              onClick={() => setDialog("comments")} />
            <Row id="active-status" icon={Activity} label="Show when you're active"
              action={<Switch label="Show when you're active" checked={!hideActive} onChange={toggleActive} />} />
            <Row icon={BookUser} label="Contacts"
              onClick={() => setDialog("contacts")} />
          </Group>

          <Group title="What you see">
            <Row icon={Sparkles} label="Your interests"
              value={interests?.length ? interests.map((id) => interestById(id)?.label).filter(Boolean).join(", ") : "None picked yet"}
              onClick={openInterests} />
            <Row icon={EyeOff} label="Hidden words"
              value={hiddenWords?.length ? plural(hiddenWords.length, "word or phrase", "words or phrases") : "None"}
              onClick={() => setDialog("hidden")} />
            <Row id="hide-ai" icon={WandSparkles} label="Hide posts edited with AI"
              action={<Switch label="Hide posts edited with AI" checked={hideAi} onChange={toggleAi} />} />
          </Group>

          <Group title="Blocked and muted">
            <Row icon={VolumeX} label="Muted accounts"
              value={muted.size ? `${muted.size} muted` : "No one"}
              onClick={() => setDialog("muted")} />
            <Row icon={Ban} label="Blocked accounts"
              value={blockedList === null ? "Loading…" : blockedList.length ? `${blockedList.length} blocked` : "No one"}
              onClick={() => setDialog("blocked")} />
          </Group>

          <AppearanceGroup />

          <Group title="Your data">
            <DataExportRow />
            <Row icon={Cookie} label="Cookies and storage"
              value={consent === null ? "Not chosen yet: essential only"
                : optionalItems().every((i) => consent[i.id]) ? "Everything allowed"
                : optionalItems().some((i) => consent[i.id]) ? "Some extras allowed" : "Essential only"}
              onClick={openCookieChoices} />
          </Group>

          <Group title="Help and policies">
            <Row icon={BookOpen} label="Help" onClick={() => navigate("/help")} />
            <Row icon={Compass} label="Full tour of Mesh" onClick={replayTour} />
            <Row icon={LifeBuoy} label="Contact Mesh" value={BUSINESS.supportEmail} onClick={() => { window.location.href = `mailto:${BUSINESS.supportEmail}`; }} />
            <Row icon={BookOpen} label="Community Guidelines" onClick={() => navigate("/legal/guidelines")} />
            <Row icon={FileText} label="Terms and Privacy Policy"
              value={accepted ? `Version ${profile.termsVersion}, accepted ${new Date(accepted).toLocaleDateString()}` : "Accepted before this was recorded"}
              help={outdated ? "Updated since you accepted them." : null}
              onClick={() => navigate("/legal/privacy")} />
            <Row icon={Scale} label="All policies" onClick={() => navigate("/legal")} />
            <Row id="licenses" icon={FileText} label="Open-source licences" onClick={() => window.open("/licenses.txt", "_blank", "noopener")} />
          </Group>

          {role && (
            <Group title="Mesh staff">
              <Row icon={Gavel} label="Moderation" onClick={() => navigate("/account/moderation")} />
              {role === "admin" && <Row icon={Megaphone} label="Ads" onClick={() => navigate("/account/ads")} />}
              {role === "admin" && <Row icon={ChartColumn} label="Stats" onClick={() => navigate("/account/stats")} />}
            </Group>
          )}

          <Group title="Sign out or leave">
            <Row icon={LogOut} label="Sign out" onClick={() => setDialog("signout")} />
            <Row icon={Trash2} label="Delete account" danger onClick={() => setDialog("delete")} />
          </Group>
          <p className="pb-2 text-center text-caption text-fg-subtle">Version {BUILT}</p>
          </>)}
        </div>
      </div>

      {dialog === "private" && (
        <PrivacyDialog onClose={() => setDialog(null)} making="private"
          onDone={() => { setProfile({ ...profile, isPrivate: true }); setDialog(null); }} />
      )}
      {dialog === "public" && (
        <PrivacyDialog onClose={() => setDialog(null)} making="public"
          onDone={() => { setProfile({ ...profile, isPrivate: false }); setDialog(null); }} />
      )}
      {dialog === "messages" && (
        <PolicyDialog title="Who can message you" field="messagePolicy" value={profile?.messagePolicy || "everyone"}
          options={[
            { id: "everyone", label: "Everyone", blurb: "People you don't follow can message you; their messages wait in Requests." },
            { id: "following", label: "Only people you follow", blurb: "Nobody else can start a conversation with you or add you to a group." },
          ]}
          onClose={() => setDialog(null)} onSaved={(v) => { setProfile({ ...profile, messagePolicy: v }); setDialog(null); }} />
      )}
      {dialog === "comments" && (
        <PolicyDialog title="Who can comment on your posts" field="commentPolicy" value={profile?.commentPolicy || "everyone"}
          options={[
            { id: "everyone", label: "Everyone", blurb: "Anyone who can see a post can comment on it." },
            { id: "following", label: "Only people you follow", blurb: "Everyone else can read comments but not add them." },
            { id: "off", label: "No one", blurb: "Comments are closed on all your posts. Existing ones stay visible." },
          ]}
          onClose={() => setDialog(null)} onSaved={(v) => { setProfile({ ...profile, commentPolicy: v }); setDialog(null); }} />
      )}
      {dialog === "requests" && (
        <RequestsDialog requests={requests || []} onClose={() => setDialog(null)}
          onChange={(list, approved) => { setRequests(list); if (approved) setProfile({ ...profile, followerCount: (profile.followerCount || 0) + 1 }); }} />
      )}
      {dialog === "blocked" && (
        <BlockedDialog list={blockedList || []} onClose={() => setDialog(null)} onChange={setBlockedList} />
      )}
      {dialog === "muted" && <MutedDialog onClose={() => setDialog(null)} />}
      {dialog === "hidden" && (
        <HiddenWordsDialog initial={hiddenWords || []} onClose={() => setDialog(null)}
          onSaved={(list) => { setHiddenWords(list); setDialog(null); }} />
      )}
      {dialog === "password" && <PasswordDialog onClose={() => setDialog(null)} />}
      {dialog === "contacts" && <Suspense fallback={null}><ContactSync onClose={() => setDialog(null)} /></Suspense>}
      {dialog === "journalist" && <JournalistApply onClose={() => setDialog(null)} />}
      {dialog === "advertise" && (
        <Suspense fallback={null}>
          <AdRequestEditor mode="request" onClose={() => setDialog(null)} onSaved={() => setDialog(null)} />
        </Suspense>
      )}
      {dialog === "birthyear" && (
        <BirthYearDialog onClose={() => setDialog(null)} onSaved={(y) => { setProfile({ ...profile, birthYear: y }); setDialog(null); }} />
      )}
      {dialog === "delete" && <DeleteDialog hasPassword={hasPassword} onClose={() => setDialog(null)} />}
      {dialog === "signout" && (
        <Dialog title="Sign out of Mesh?" variant="center" size="sm" onClose={() => setDialog(null)}>
          <p className="text-callout text-fg-muted">You'll need to sign in again on this device.</p>
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button onClick={() => setDialog(null)}>Cancel</Button>
            <Button variant="primary" icon={LogOut} onClick={() => { clearAllDrafts(); signOutHere(); navigate("/", { replace: true }); }}>Sign out</Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
