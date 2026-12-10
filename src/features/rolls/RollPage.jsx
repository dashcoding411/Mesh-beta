import { useCallback, useEffect, useState } from "react";
import { Aperture } from "lucide-react";
import { fetchRoll, isDeveloped, isMember, tsMillis } from "@/data";
import { useShell } from "@/app/shell/ShellContext";
import Button from "@/components/ui/Button";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/States";
import { usePageTitle } from "@/lib/hooks/usePageTitle";
import { navigate } from "@/lib/router";
import Developed from "./Developed";
import { doneJoining, rollBeingJoined } from "./joining";
import { forgetRoll, rememberedRoll, rememberRoll } from "./myRolls";
import RollFrame from "./RollFrame";
import { GuestInvite, Invite } from "./RollInvite";
import Shooting from "./Shooting";

/** One roll: its invite, then shooting, then (once it's developed) its photos. */
export default function RollPage({ rollId }) {
  const { guest } = useShell();
  // Starts as it was last time, to open straight away. Undefined until it's
  // known, and null if there's no such roll.
  const [roll, setRoll] = useState(() => rememberedRoll(rollId));
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // They tapped "Sign up to join" here, and now they have.
  const [joining] = useState(() => !guest && rollBeingJoined() === rollId);
  usePageTitle(roll?.title || "Roll", 1);

  /** Resolves to the roll as it is now, or undefined if it couldn't be fetched. */
  const load = useCallback(() => fetchRoll(rollId).then((fresh) => {
    // One developed early opens straight away, even if this phone's clock is a little behind.
    const at = fresh ? tsMillis(fresh.developAt) : 0;
    setNow((n) => Math.max(n, Date.now(), at <= Date.now() + 5000 ? at : 0));
    setRoll(fresh);
    if (!fresh) forgetRoll(rollId);
    return fresh;
  }, () => {
    setFailed(true);
    return undefined;
  }), [rollId]);

  useEffect(() => {
    if (guest) return undefined;
    doneJoining();
    load();
    // Coming back to Mesh, or back online, see how it is now.
    const onShow = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("online", onShow);
    return () => {
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("online", onShow);
    };
  }, [guest, load]);
  useEffect(() => { if (roll) rememberRoll(roll); }, [roll]);
  const developed = isDeveloped(roll, now);
  // Tick until it's developed, so it opens up if it does while you're looking at it.
  useEffect(() => {
    if (developed) return undefined;
    const t = setInterval(() => setNow((n) => Math.max(n, Date.now())), 15000);
    return () => clearInterval(t);
  }, [developed]);

  if (guest) return <GuestInvite rollId={rollId} />;
  if (roll === undefined) {
    return (
      <RollFrame>
        {failed ? <ErrorState title="Couldn't load this roll" onRetry={() => { setFailed(false); load(); }} /> : (
          <div className="space-y-3"><Skeleton className="h-10 w-2/3" /><Skeleton className="h-40 !rounded-card" /></div>
        )}
      </RollFrame>
    );
  }
  if (roll === null) {
    return (
      <RollFrame>
        <EmptyState icon={Aperture} title="This roll isn't here" body="It may have been deleted, or the link is wrong."
          action={<Button onClick={() => navigate("/rolls")}>Your rolls</Button>} />
      </RollFrame>
    );
  }
  if (!isMember(roll)) return <Invite roll={roll} developed={developed} joining={joining} onChange={setRoll} reload={load} />;
  return developed
    ? <Developed roll={roll} onChange={setRoll} />
    : <Shooting roll={roll} now={now} onChange={setRoll} reload={load} />;
}
