import { useEffect, useState } from "react";
import { Aperture, Copy, Lock } from "lucide-react";
import { developLabel, isDeveloped, isMember, joinRoll, MAX_MEMBERS, me, SHOTS_PER_PERSON, tsMillis } from "@/data";
import Button from "@/components/ui/Button";
import { useToast } from "@/components/ui/toast-context";
import { isIOS, isStandalone } from "@/lib/install";
import { siteOrigin } from "@/lib/native";
import { authPath, navigate } from "@/lib/router";
import { noteJoining } from "./joining";
import RollFrame from "./RollFrame";
import SevenSeg from "./SevenSeg";

// Apps that open links in their own browser, which keeps its own sign-in.
const IN_APP_BROWSER = /Instagram|FBAN|FBAV|FB_IAB|Messenger|Snapchat|TikTok|musical_ly|BytedanceWebview|LinkedInApp|Twitter|Line\//i;

/** An invite opened by someone who isn't signed in. */
export function GuestInvite({ rollId }) {
  const toast = useToast();
  // What they'll want next, so it opens at a tap.
  useEffect(() => { import("@/features/auth/AuthPage").catch(() => {}); }, []);
  // Links never open in Mesh on an iPhone's home screen (M.A.T.H): they open
  // in Safari, or inside the app they were tapped in, each signed in (or not)
  // on its own. So someone already on Mesh can land here signed out.
  const why = IN_APP_BROWSER.test(navigator.userAgent)
    ? "This link opened inside another app's browser, which doesn't know you're signed in to Mesh. Copy the link and open it in Mesh, or in Safari or Chrome where you're signed in."
    : isIOS() && !isStandalone()
      ? "Links open in Safari, which signs in separately from Mesh on your home screen. Open Mesh from your home screen and tap Scan QR code in Rolls, or copy this link and tap Paste link there. Or log in here."
      : "You're not signed in on this browser. Log in, or copy the link and open it where you use Mesh.";
  const copy = async () => {
    try { await navigator.clipboard.writeText(siteOrigin() + window.location.pathname); toast({ title: "Link copied" }); }
    catch { toast({ tone: "error", title: "Couldn't copy", body: "Copy it from the address bar instead." }); }
  };
  const signIn = (how) => {
    noteJoining(rollId);
    navigate(authPath(how));
  };
  return (
    <RollFrame title="You're invited to a roll">
      <div className="text-center">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#111114] text-[#ff9b2f]"><Aperture size={30} aria-hidden="true" /></span>
        <h1 className="mt-4 font-display text-title-1">You're invited to a roll</h1>
        <p className="mx-auto mt-2 max-w-md text-body text-fg-muted">
          A roll is a shared disposable camera. Everyone gets {SHOTS_PER_PERSON} shots, nobody sees a thing until it develops, then everyone gets every photo at once. Join Mesh to add your shots and see everyone's.
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <Button variant="primary" onClick={() => signIn("signup")}>Sign up to join</Button>
          <Button onClick={() => signIn("login")}>Log in</Button>
        </div>
        <section aria-labelledby="have-mesh" className="mx-auto mt-8 max-w-md rounded-card border border-line bg-surface p-4 text-left">
          <h2 id="have-mesh" className="text-callout font-semibold">Already on Mesh?</h2>
          <p className="mt-1 text-callout text-fg-muted">{why}</p>
          <Button className="mt-3" icon={Copy} onClick={copy}>Copy invite link</Button>
        </section>
      </div>
    </RollFrame>
  );
}

/** Why nobody can join a roll any more, or "". */
function closedWhy(roll, developed) {
  if (developed) return "This roll has developed. Only people who joined before then can see it.";
  if (!roll.open) return "Joining is closed for this roll. Ask whoever started it to open it again.";
  return (roll.members || []).length >= MAX_MEMBERS ? `This roll is full (${MAX_MEMBERS} people).` : "";
}

/** A roll you're not in yet. `joining`: they've asked to join already, before signing in. */
export function Invite({ roll, developed, joining, onChange, reload }) {
  const toast = useToast();
  const members = roll.members || [];
  const closed = closedWhy(roll, developed);
  const [atOnce] = useState(joining && !closed);
  const [busy, setBusy] = useState(atOnce);

  const join = async () => {
    try {
      await joinRoll(roll);
    } catch (err) {
      const fresh = await reload();
      // Unless they're in after all (an earlier try got there late).
      if (!isMember(fresh)) {
        setBusy(false);
        // If it's closed, this page says why now.
        if (fresh === undefined || (fresh && !closedWhy(fresh, isDeveloped(fresh)))) {
          toast({ tone: "error", title: "Couldn't join", body: err?.code === "permission-denied" ? "Try again in a moment." : "Check your connection and try again." });
        }
        return;
      }
    }
    toast({ title: "You're in", body: `You've got ${SHOTS_PER_PERSON} shots.` });
    onChange({ ...roll, members: [...members, me()] });
  };
  useEffect(() => { if (atOnce) (async () => { await join(); })(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <RollFrame title={roll.title}>
      <div className="text-center">
        <RollStamp roll={roll} />
        <p className="mt-5 text-caption font-semibold uppercase tracking-wider text-fg-subtle">@{roll.ownerName}'s roll</p>
        <h1 className="mt-1 font-display text-title-1">{roll.title}</h1>
        <p className="mt-2 text-body text-fg-muted">
          {members.length} {members.length === 1 ? "person" : "people"} · {roll.photoCount || 0} shots so far ·
          {developed ? " developed" : ` develops ${developLabel(tsMillis(roll.developAt))}`}
        </p>
        {closed ? (
          <>
            <p className="mx-auto mt-6 flex max-w-sm items-start gap-2 rounded-card border border-line bg-surface p-4 text-left text-callout text-fg-muted">
              <Lock size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> {closed}
            </p>
            {!developed && <Button className="mt-4" onClick={reload}>Try again</Button>}
          </>
        ) : (
          <>
            <Button variant="primary" size="lg" className="mt-6" loading={busy} onClick={() => { setBusy(true); join(); }}>Join and get {SHOTS_PER_PERSON} shots</Button>
            <p className="mx-auto mt-3 max-w-sm text-caption text-fg-subtle">
              Nobody sees the photos until it develops, you included.
            </p>
          </>
        )}
      </div>
    </RollFrame>
  );
}

// The roll's name and develop time on a little film canister.
function RollStamp({ roll }) {
  return (
    <span className="mx-auto inline-flex flex-col items-center gap-2 rounded-card bg-[#111114] px-6 py-4 text-white" aria-hidden="true">
      <Aperture size={30} className="text-[#ff9b2f]" />
      <SevenSeg text={String(roll.photoCount || 0).padStart(3, "0")} height={26} color="#ff9b2f" glow />
      <span className="text-[11px] font-semibold uppercase tracking-[.2em] text-white/60">shots</span>
    </span>
  );
}
