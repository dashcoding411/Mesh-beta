import { useEffect, useState } from "react";
import { Check, RotateCcw, X } from "lucide-react";
import { openWatch } from "@/data";
import { navigate } from "@/lib/router";
import { holdReload } from "@/app/reload";
import { cancelUpload, dismissUpload, retryUpload, useUploads } from "./uploadJobs";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";

const DONE_FOR = 12_000; // a finished card stays this long

// "about 2 min left", once there's enough to go on.
function timeLeft(job, now) {
  const elapsed = (now - job.startedAt) / 1000;
  if (job.progress < 3 || elapsed < 2) return "";
  const left = (elapsed * (100 - job.progress)) / job.progress;
  if (left < 10) return "a few seconds left";
  if (left < 60) return `about ${Math.ceil(left / 10) * 10} seconds left`;
  return `about ${Math.ceil(left / 60)} min left`;
}

/**
 * Cards for posts uploading in the background (features/composer/uploadJobs.js): progress
 * and time left, then a link to the post once it's live, or a way to try
 * again. On a phone they sit under the header; on a computer, bottom left.
 */
export default function UploadStatus() {
  const jobs = useUploads();
  const uploading = jobs.some((j) => j.state === "uploading");

  // Closing the tab would stop the upload, so the browser asks first.
  useEffect(() => {
    if (!uploading) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    const release = holdReload();
    return () => { window.removeEventListener("beforeunload", warn); release(); };
  }, [uploading]);

  if (!jobs.length) return null;
  return (
    <div className="pointer-events-none fixed inset-x-3 top-[calc(env(safe-area-inset-top)+4rem)] z-overlay flex flex-col gap-2 md:inset-x-auto md:bottom-6 md:left-6 md:top-auto md:w-[22rem]">
      {jobs.map((job) => <UploadCard key={job.id} job={job} />)}
    </div>
  );
}

function UploadCard({ job }) {
  const { state, label, post } = job;
  const [now, setNow] = useState(() => Date.now());
  // Time left is worked out against the clock, so it moves between updates.
  useEffect(() => {
    if (state !== "uploading") return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [state]);
  useEffect(() => {
    if (state !== "done") return undefined;
    const t = setTimeout(() => dismissUpload(job.id), DONE_FOR);
    return () => clearTimeout(t);
  }, [state, job.id]);

  const pending = post?.visibility === "pending";
  const title = state === "uploading" ? `Posting your ${label}`
    : state === "failed" ? `Couldn't post your ${label}`
      : pending ? "Sent to the circle's admins"
        : `Your ${label} is live`;
  const sub = state === "uploading"
    ? job.progress === 0 ? "Getting it ready" : [`${job.progress}%`, timeLeft(job, now)].filter(Boolean).join(" · ")
    : state === "failed" ? job.error
      : pending ? "It'll appear once someone approves it." : "It's on your profile now.";

  const view = () => {
    dismissUpload(job.id);
    if (post.groupId) navigate(`/circles/${post.groupId}`);
    else if (post.kind === "video") openWatch(post.id);
    else navigate(`/flicks/${post.id}`);
  };

  return (
    <div role="group" aria-label={title}
      className="pointer-events-auto flex items-center gap-3 rounded-card border border-line bg-surface/95 p-2.5 shadow-overlay backdrop-blur glass-solid anim-rise">
      <span className="relative h-14 w-10 shrink-0 overflow-hidden rounded-[8px] bg-black">
        {job.cover && <img src={job.cover} alt="" className="h-full w-full object-cover" />}
        {state === "done" && (
          <span className="absolute inset-0 flex items-center justify-center bg-black/35 text-white" aria-hidden="true">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-success text-white"><Check size={14} strokeWidth={3} /></span>
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-callout font-semibold leading-snug" aria-live="polite">{title}</span>
        <span className={`line-clamp-2 block text-caption tabular ${state === "failed" ? "text-danger-text" : "text-fg-subtle"}`}>{sub}</span>
        {state === "uploading" && (
          <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-surface-3" role="progressbar"
            aria-valuenow={job.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`${label} upload`}>
            <span className="block h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${Math.max(2, job.progress)}%` }} />
          </span>
        )}
      </span>
      {state === "done" && !pending && <Button size="sm" variant="primary" onClick={view}>View</Button>}
      {state === "failed" && <IconButton icon={RotateCcw} size={17} label="Try again" className="text-accent-text" onClick={() => retryUpload(job.id)} />}
      <IconButton icon={X} size={16}
        label={state === "uploading" ? `Cancel your ${label}` : state === "failed" ? `Give up on your ${label}` : "Close"}
        onClick={() => (state === "done" ? dismissUpload(job.id) : cancelUpload(job.id))} />
    </div>
  );
}
