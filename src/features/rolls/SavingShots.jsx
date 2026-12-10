import { retryShots } from "@/data";
import { codeMissing } from "@/app/reload";
import { useUnsavedShots } from "./useRollShots";

/** How saving your shots on a roll is going, while any are still to be saved. */
export default function SavingShots({ rollId, className = "" }) {
  const { unsaved, waiting, problem, atRisk } = useUnsavedShots(rollId);
  if (!unsaved) return null;
  const shots = `${unsaved} ${unsaved === 1 ? "shot" : "shots"}`;
  let text = `Saving ${shots}…`;
  let action = null;
  if (waiting) {
    action = { label: "Try now", run: () => { retryShots().catch(() => {}); } };
    if (codeMissing(problem) && navigator.onLine) {
      text = `Reload Mesh to finish saving ${shots}.`;
      action = { label: "Reload", run: () => window.location.reload() };
    } else if (problem?.retryable === false) {
      text = problem.message;
    } else {
      text = atRisk
        ? `${shots} still to save. Keep Mesh open.`
        : `${shots} safe on this phone, and will save when there's signal.`;
    }
  } else if (atRisk) {
    text = `Saving ${shots}. Keep Mesh open.`;
  }
  return (
    <p role="status" className={`text-center text-caption ${className}`}>
      {text}
      {action && <button type="button" onClick={action.run} className="ml-1.5 min-h-8 font-semibold underline">{action.label}</button>}
    </p>
  );
}
