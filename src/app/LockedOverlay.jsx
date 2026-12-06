import { ArrowLeft } from "lucide-react";
import IconButton from "@/components/ui/IconButton";
import LockScreen from "@/features/brick/LockScreen";
import { goBack } from "@/lib/router";

/** A locked section's screen over an overlay (a post or the player) opened while it's locked. */
export default function LockedOverlay({ section, lock, brick }) {
  return (
    <div role="dialog" aria-modal="true" aria-label="Locked"
      className="fixed inset-0 z-overlay flex flex-col bg-canvas anim-fade md:right-[76px] xl:right-64">
      <div className="flex h-14 items-center px-2 pt-safe">
        <IconButton icon={ArrowLeft} label="Back" onClick={() => goBack("/messages")} />
      </div>
      <LockScreen section={section} lock={lock} opensAt={brick.opensAt(section)} now={brick.now} parentName={brick.policy?.parent?.parentName} />
    </div>
  );
}
