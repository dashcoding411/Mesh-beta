import { useEffect, useState } from "react";
import { Lock, Ban, UserPlus, Check, X, Plus, VolumeX } from "lucide-react";

import {
  setPrivacySettings, setPostsVisibility, removeMyReposts, approveFollowRequest, declineFollowRequest, unblockUser, openUserProfile, saveHiddenWords, fetchProfile,
} from "@/data";
import IconButton from "@/components/ui/IconButton";
import Avatar from "@/components/ui/Avatar";
import { EmptyState } from "@/components/ui/States";
import { useShell } from "@/app/shell/ShellContext";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import { Field, Input, Checkbox } from "@/components/ui/Field";
import { useToast } from "@/components/ui/toast-context";

// Going private also flips public posts to followers-only (the rules require it).
export function PrivacyDialog({ making, canPublic = true, onClose, onDone }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [republish, setRepublish] = useState(false);

  const go = async () => {
    setBusy(true);
    try {
      if (making === "private") {
        await setPrivacySettings({ isPrivate: true });
        const { done } = await setPostsVisibility("followers");
        await removeMyReposts();
        toast({ title: "Your account is private", body: done ? `${done} post${done === 1 ? "" : "s"} switched to followers-only.` : "New followers will need your approval." });
      } else {
        await setPrivacySettings({ isPrivate: false });
        if (republish) {
          const { done } = await setPostsVisibility("public");
          toast({ title: "Your account is public", body: `${done} post${done === 1 ? "" : "s"} made public again.` });
        } else toast({ title: "Your account is public", body: "Your existing posts stay followers-only." });
      }
      onDone();
    } catch {
      toast({ tone: "error", title: "Couldn't change your account's privacy" });
      setBusy(false);
    }
  };

  return (
    <Dialog title={making === "private" ? "Make your account private?" : "Make your account public?"} onClose={onClose} size="sm">
      {making === "private" ? (
        <ul className="space-y-2 text-callout text-fg-muted">
          <li>New followers will need your approval. People who already follow you stay.</li>
          <li>Your public posts become followers-only, and new posts are followers-only.</li>
          <li>Your stories are for followers only.</li>
          <li>Your reposts are removed, since reposts are public. You can repost again if you go public.</li>
          <li>Posts inside circles follow each circle's own settings.</li>
        </ul>
      ) : (
        <>
          <p className="text-callout text-fg-muted">Anyone will be able to follow you without asking. Pending requests stay until you answer them.</p>
          {canPublic && (
            <div className="mt-3 rounded-card border border-line bg-surface-2 px-3">
              <Checkbox checked={republish} onChange={setRepublish} description="Otherwise they stay followers-only.">
                Also make my followers-only posts public
              </Checkbox>
            </div>
          )}
        </>
      )}
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" icon={Lock} loading={busy} onClick={go}>
          {making === "private" ? "Make private" : "Make public"}
        </Button>
      </div>
    </Dialog>
  );
}

export function PolicyDialog({ title, field, value, options, onClose, onSaved }) {
  const toast = useToast();
  const [choice, setChoice] = useState(value);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await setPrivacySettings({ [field]: choice });
      toast({ title: "Saved" });
      onSaved(choice);
    } catch {
      toast({ tone: "error", title: "Couldn't save that" });
      setBusy(false);
    }
  };
  return (
    <Dialog title={title} onClose={onClose} size="sm">
      <div role="radiogroup" aria-label={title} className="space-y-2">
        {options.map((o) => (
          <label key={o.id} className={`press flex min-h-14 cursor-pointer items-start gap-3 rounded-card border p-3 transition-colors ${
            choice === o.id ? "border-accent-text bg-accent-soft" : "border-line hover:border-line-strong"
          }`}>
            <input type="radio" name={field} checked={choice === o.id} onChange={() => setChoice(o.id)} className="mt-1 h-4 w-4 accent-violet-600" />
            <span>
              <span className="block text-callout font-semibold">{o.label}</span>
              <span className="block text-caption text-fg-muted">{o.blurb}</span>
            </span>
          </label>
        ))}
      </div>
      <Button variant="primary" full className="mt-5" loading={busy} disabled={choice === value} onClick={save}>Save</Button>
    </Dialog>
  );
}

export function RequestsDialog({ requests, onClose, onChange }) {
  const toast = useToast();
  const [busy, setBusy] = useState("");
  const decide = async (r, approve) => {
    setBusy(r.id);
    try {
      if (approve) await approveFollowRequest(r); else await declineFollowRequest(r);
      onChange(requests.filter((x) => x.id !== r.id), approve);
      toast({ title: approve ? `@${r.username || "They"} can now see your posts` : "Request declined" });
    } catch {
      toast({ tone: "error", title: "Couldn't answer that request" });
    } finally { setBusy(""); }
  };
  return (
    <Dialog title="Follow requests" onClose={onClose}>
      {requests.length === 0 ? (
        <EmptyState compact icon={UserPlus} title="No one's waiting" />
      ) : (
        <ul className="space-y-1">
          {requests.map((r) => (
            <li key={r.id} className="flex min-h-14 items-center gap-3 rounded-control px-2">
              <button type="button" onClick={() => { onClose(); openUserProfile(r.id); }} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                <Avatar profile={{ username: r.username || "?" }} size={40} />
                <span className="truncate text-callout font-medium">@{r.username || "someone"}</span>
              </button>
              <Button size="sm" variant="primary" icon={Check} loading={busy === r.id} onClick={() => decide(r, true)}>Approve</Button>
              <IconButton icon={X} label={`Decline @${r.username || "request"}`} disabled={busy === r.id} onClick={() => decide(r, false)} />
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

export function BlockedDialog({ list, onClose, onChange }) {
  const toast = useToast();
  const { setBlocked } = useShell();
  const unblock = async (b) => {
    try {
      await unblockUser(b.id);
      onChange(list.filter((x) => x.id !== b.id));
      setBlocked((prev) => { const n = new Set(prev); n.delete(b.id); return n; });
      toast({ title: `Unblocked @${b.username || "them"}` });
    } catch { toast({ tone: "error", title: "Couldn't unblock" }); }
  };
  return (
    <Dialog title="Blocked accounts" onClose={onClose}>
      {list.length === 0 ? (
        <EmptyState compact icon={Ban} title="You haven't blocked anyone" />
      ) : (
        <ul className="space-y-1">
          {list.map((b) => (
            <li key={b.id} className="flex min-h-14 items-center gap-3 rounded-control px-2">
              <Avatar profile={{ username: b.username || "?" }} size={40} />
              <span className="min-w-0 flex-1 truncate text-callout">@{b.username || "someone"}</span>
              <Button size="sm" onClick={() => unblock(b)}>Unblock</Button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

// Muted accounts are stored as ids; resolve handles for display.
export function MutedDialog({ onClose }) {
  const { muted, toggleMute } = useShell();
  const [people, setPeople] = useState(null);
  useEffect(() => {
    let live = true;
    Promise.all([...muted].slice(0, 200).map((id) => fetchProfile(id).catch(() => null)))
      .then((list) => { if (live) setPeople(list.filter(Boolean)); });
    return () => { live = false; };
    // Resolve once per mount; unmutes update the list locally.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const shown = people?.filter((p) => muted.has(p.id));
  return (
    <Dialog title="Muted accounts" onClose={onClose}>
      {shown === undefined ? (
        <div className="space-y-2" role="status" aria-label="Loading muted accounts">
          {[0, 1].map((i) => <div key={i} className="skeleton h-14 rounded-control" />)}
        </div>
      ) : shown.length === 0 ? (
        <EmptyState compact icon={VolumeX} title="You haven't muted anyone" />
      ) : (
        <ul className="space-y-1">
          {shown.map((p) => (
            <li key={p.id} className="flex min-h-14 items-center gap-3 rounded-control px-2">
              <Avatar profile={p} size={40} />
              <button type="button" onClick={() => { onClose(); openUserProfile(p.id); }} className="min-w-0 flex-1 text-left">
                <span className="block truncate text-callout font-medium">{p.name || p.username}</span>
                <span className="block truncate text-caption text-fg-subtle">@{p.username}</span>
              </button>
              <Button size="sm" onClick={() => toggleMute({ id: p.id, username: p.username }, false)}>Unmute</Button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

// Private hidden-words list, applied client-side across feeds, search and comments.
export function HiddenWordsDialog({ initial, onClose, onSaved }) {
  const toast = useToast();
  const [words, setWords] = useState(initial);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const add = (e) => {
    e?.preventDefault();
    const w = draft.trim().toLowerCase();
    if (!w || words.includes(w) || words.length >= 200) return;
    setWords([...words, w.slice(0, 60)]);
    setDraft("");
  };
  const save = async () => {
    setBusy(true);
    try {
      const list = await saveHiddenWords(words);
      toast({ title: "Hidden words saved" });
      onSaved(list);
    } catch {
      toast({ tone: "error", title: "Couldn't save them" });
      setBusy(false);
    }
  };

  return (
    <Dialog title="Hidden words" onClose={busy ? undefined : onClose}
      footer={<div className="flex justify-end gap-2">
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="primary" loading={busy} onClick={save}>Save</Button>
      </div>}>
      <p className="mb-4 text-callout text-fg-muted">Posts and comments with these are hidden for you.</p>
      <form onSubmit={add} className="flex items-end gap-2">
        <Field label="Add a word or phrase" className="flex-1">
          <Input value={draft} maxLength={60} onChange={(e) => setDraft(e.target.value)} placeholder="e.g. spoilers" />
        </Field>
        <Button type="submit" icon={Plus} disabled={!draft.trim()}>Add</Button>
      </form>
      {words.length > 0 ? (
        <ul className="mt-4 flex flex-wrap gap-2" aria-label="Your hidden words">
          {words.map((w) => (
            <li key={w} className="inline-flex min-h-9 items-center gap-1 rounded-full bg-surface-2 pl-3 text-callout">
              {w}
              <IconButton icon={X} label={`Remove ${w}`} size={14} onClick={() => setWords(words.filter((x) => x !== w))} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-caption text-fg-subtle">No hidden words yet.</p>
      )}
    </Dialog>
  );
}
