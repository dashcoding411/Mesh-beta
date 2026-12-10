import { useEffect, useState } from "react";
import { Aperture, CalendarPlus, Share2, Users } from "lucide-react";
import { countdownLabel, developLabel, me, openUserProfile, SHOTS_PER_PERSON, tsMillis } from "@/data";
import Avatar from "@/components/ui/Avatar";
import Button from "@/components/ui/Button";
import { useLiveCards } from "@/lib/profileCache";
import { remind } from "@/lib/push";
import { navigate } from "@/lib/router";
import { warmUp } from "@/lib/safety/imageCheck";
import RollCamera from "./RollCamera";
import { InviteDialog, ManageDialogs, RemindDialog, RollMenu } from "./RollDialogs";
import RollFrame from "./RollFrame";
import SavingShots from "./SavingShots";
import SevenSeg from "./SevenSeg";
import { useShotsUsed } from "./useRollShots";

/** A roll you're in that hasn't developed yet. */
export default function Shooting({ roll, now, onChange, reload }) {
  const { used, slow, retry } = useShotsUsed(roll.id);
  const [camera, setCamera] = useState(false);
  const [dialog, setDialog] = useState(() => (new URLSearchParams(window.location.search).get("invite") === "1" ? "invite" : null));
  const members = roll.members || [];
  const people = useLiveCards(members);
  const owner = roll.ownerId === me();
  const at = tsMillis(roll.developAt);
  const left = used === null ? null : Math.max(0, SHOTS_PER_PERSON - used);

  // A roll you've just started opens on its invite: this once, not each time it's reloaded.
  useEffect(() => {
    if (window.location.search) window.history.replaceState(window.history.state, "", window.location.pathname);
  }, []);
  // With notifications on, make sure this roll will tell you when it develops.
  useEffect(() => { remind("roll", roll.id).catch(() => {}); }, [roll.id]);
  // Refresh the shot total now and then while it's open and on screen.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") reload(); }, 60000);
    return () => clearInterval(t);
  }, [reload]);
  // The image check every photo needs, downloaded once the page has settled.
  useEffect(() => {
    if (navigator.connection?.saveData) return undefined;
    const t = setTimeout(warmUp, 2000);
    return () => clearTimeout(t);
  }, []);

  return (
    <RollFrame title={roll.title} right={<RollMenu roll={roll} owner={owner} onChange={onChange} onDialog={setDialog} />}>
      <div className="text-center">
        <p className="text-caption font-semibold uppercase tracking-wider text-fg-subtle">
          Develops {developLabel(at, now)}{roll.film === "mono" ? " · Black & white" : ""}
        </p>
        <h1 className="mt-1 font-display text-title-1">{roll.title}</h1>
        <p className="mt-1 text-callout text-fg-muted">in {countdownLabel(at, now)}</p>
      </div>

      <div className="mt-6 rounded-card bg-[#111114] p-5 text-white">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[.2em] text-white/60">Your shots left</p>
            <div className="mt-2">{left === null ? <span className="block h-[34px]" /> : <SevenSeg text={String(left).padStart(2, "0")} height={34} color="#ffffff" />}</div>
          </div>
          <div className="text-right">
            <p className="text-[11px] font-semibold uppercase tracking-[.2em] text-white/60">Everyone</p>
            <div className="mt-2 flex justify-end"><SevenSeg text={String(roll.photoCount || 0).padStart(3, "0")} height={22} color="#ff9b2f" glow /></div>
          </div>
        </div>
        {/* One frame per shot, like the counter window on a disposable. */}
        <div className="mt-4 flex gap-[3px]" aria-hidden="true">
          {Array.from({ length: SHOTS_PER_PERSON }, (_, i) => (
            <span key={i} className={`h-3 flex-1 rounded-[2px] ${used !== null && i < used ? "bg-[#ff9b2f]" : "bg-white/15"}`} />
          ))}
        </div>
        <Button variant="primary" size="lg" full className="mt-5 !bg-white !text-black hover:!bg-white/90" icon={Aperture}
          loading={left === null && !slow} disabled={left === 0} onClick={left === null ? retry : () => setCamera(true)}>
          {left === 0 ? "You've used all 27" : left === null && slow ? "Try again" : "Shoot"}
        </Button>
        {left === null && slow && (
          <p className="mt-2 text-center text-caption text-white/70" role="status">Couldn't check your shots. Is there signal?</p>
        )}
        <SavingShots rollId={roll.id} className="mt-2 text-white/70" />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button icon={Share2} onClick={() => setDialog("invite")}>Invite people</Button>
        <Button icon={CalendarPlus} onClick={() => setDialog("remind")}>Remind me at 9</Button>
      </div>

      <section aria-labelledby="roll-people" className="mt-8">
        <h2 id="roll-people" className="mb-3 flex items-center gap-2 text-title-3"><Users size={18} aria-hidden="true" /> In this roll · {members.length}</h2>
        <ul className="flex flex-wrap gap-2">
          {members.map((uid) => {
            const p = people.get(uid);
            return (
              <li key={uid}>
                <button type="button" onClick={() => openUserProfile(uid)} className="press inline-flex min-h-10 items-center gap-2 rounded-full bg-surface-2 py-1 pl-1 pr-3 text-caption font-medium hover:bg-surface-3">
                  <Avatar profile={p || { username: "?" }} size={28} />
                  {uid === me() ? "You" : p ? `@${p.username}` : "Someone"}
                  {uid === roll.ownerId && <span className="text-accent-text">· started it</span>}
                </button>
              </li>
            );
          })}
        </ul>
        {!roll.open && <p className="mt-3 text-caption text-fg-subtle">Joining is closed.</p>}
        {roll.gatheringId && (
          <button type="button" onClick={() => navigate(`/gatherings/${roll.gatheringId}`)} className="mt-4 text-callout font-semibold text-accent-text hover:underline">
            Open the gathering
          </button>
        )}
      </section>

      {camera && left !== null && <RollCamera roll={roll} used={used} onClose={() => { setCamera(false); reload(); }} />}
      {dialog === "invite" && <InviteDialog roll={roll} onClose={() => setDialog(null)} />}
      {dialog === "remind" && <RemindDialog roll={roll} onClose={() => setDialog(null)} />}
      <ManageDialogs roll={roll} dialog={dialog} onDialog={setDialog} onChange={onChange} people={people} onDeveloped={reload} />
    </RollFrame>
  );
}
