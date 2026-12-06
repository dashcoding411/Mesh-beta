import { useState } from "react";
import {
  Link2, Share2, EyeOff, Flag, Trash2, UserRound, Check, Send, ShieldAlert, Pencil, VolumeX, Info,
} from "lucide-react";
import {
  sendPostTo, hidePost, reportPost, deletePost, openUserProfile, kindLabel, me,
} from "@/data";
import { navigate, postUrl } from "@/lib/router";
import { whyPicked } from "@/lib/algorithm";
import { useShell } from "@/app/shell/ShellContext";
import Dialog, { ConfirmDialog } from "@/components/ui/Dialog";
import { MenuItem, MenuGroup } from "@/components/ui/Menu";
import Avatar from "@/components/ui/Avatar";
import Button from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/States";
import { useToast } from "@/components/ui/toast-context";
import ReportDialog from "@/components/ReportDialog";

async function copyLink(post, toast) {
  try {
    await navigator.clipboard.writeText(postUrl(post));
    toast({ title: "Link copied" });
  } catch {
    toast({ tone: "error", title: "Couldn't copy the link", body: postUrl(post) });
  }
}

// External share (Web Share API or copy link) and send-to-chat.
export function ShareSheet({ post, onClose }) {
  const { inbox, guest } = useShell();
  const toast = useToast();
  const [sent, setSent] = useState(new Set());
  const [busy, setBusy] = useState("");
  const chats = inbox.chats;
  // Circle posts can't be sent: the preview would leak members-only content.
  const membersOnly = post.visibility === "circle" || post.visibility === "pending";
  const canNativeShare = typeof navigator !== "undefined" && !!navigator.share;

  const nativeShare = async () => {
    try {
      await navigator.share({ title: post.title || `${kindLabel(post)} on Mesh`, url: postUrl(post) });
    } catch { /* dismissed, nothing to report */ }
  };

  const send = async (chat) => {
    setBusy(chat.id);
    try {
      await sendPostTo(post, chat.id);
      setSent((prev) => new Set(prev).add(chat.id));
    } catch (err) {
      console.error(err);
      toast({ tone: "error", title: "Couldn't send", body: "Try again in a moment." });
    } finally { setBusy(""); }
  };

  const titleOf = (c) => {
    if (c.isGroup) return c.name || "Group chat";
    const other = c.members.find((m) => m !== me());
    return c.nicknames?.[other] || c.memberNames?.[other] || "Unknown";
  };

  return (
    <Dialog title={`Share ${kindLabel(post).toLowerCase()}`} onClose={onClose}>
      <div className="grid grid-cols-2 gap-2">
        {canNativeShare && (
          <Button icon={Share2} onClick={nativeShare} className="col-span-1">Share via…</Button>
        )}
        <Button icon={Link2} onClick={() => copyLink(post, toast)} className={canNativeShare ? "" : "col-span-2"}>
          Copy link
        </Button>
      </div>

      {!guest && (<>
        <p className="mb-2 mt-6 text-label font-semibold uppercase tracking-wider text-fg-subtle">Send in Messages</p>
        {membersOnly ? (
          <p className="flex gap-2 rounded-control bg-surface-2 p-3 text-caption text-fg-muted">
            <ShieldAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            This is only for members of its circle, so it can't be sent into a conversation. The link works for members.
          </p>
        ) : (<>
        {chats === null && <p className="py-4 text-callout text-fg-muted">Loading conversations…</p>}
        {post.visibility === "followers" && (
          <p className="mb-2 flex gap-2 rounded-control bg-surface-2 p-3 text-caption text-fg-muted">
            <ShieldAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            This is followers-only. People in the chat who don't follow the author will see that it's unavailable.
          </p>
        )}
        {chats?.length === 0 && (
          <EmptyState compact icon={Send} title="No conversations yet"
            body="Start one from Messages or someone's profile, then share straight into it." />
        )}
        <ul className="space-y-1">
          {chats?.map((c) => {
            const done = sent.has(c.id);
            return (
              <li key={c.id} className="flex min-h-14 items-center gap-3 rounded-control px-2">
                <Avatar profile={{ username: titleOf(c) }} size={40} />
                <span className="min-w-0 flex-1 truncate text-callout font-medium">{titleOf(c)}</span>
                <Button size="sm" variant={done ? "ghost" : "primary"} loading={busy === c.id}
                  disabled={done} icon={done ? Check : undefined} onClick={() => send(c)}>
                  {done ? "Sent" : "Send"}
                </Button>
              </li>
            );
          })}
        </ul>
        </>)}
      </>)}
    </Dialog>
  );
}

// Why a post is in front of this viewer, when Mesh put it there: the
// ranker's reasons on For you and Flicks, or the follow that put it on Home.
// Null for their own posts and ones opened from a link.
function whyShown(post, following, myUid) {
  if (post.authorId === myUid) return null;
  const picked = whyPicked(post.id);
  if (picked) return picked;
  if (following?.has(post.authorId)) return [`You follow @${post.authorName}.`];
  const by = post.repostedBy?.find((r) => following?.has(r.uid));
  if (by) return [`@${by.username} reposted it. You follow them.`];
  return null;
}

export function PostMenu({ post, mine, canModerate, onClose, onRemoved, onEdit }) {
  const toast = useToast();
  const { toggleMute, guest, needsAccount, following } = useShell();
  const [mode, setMode] = useState("menu"); // menu | report | delete | why
  const why = whyShown(post, following, me());
  const [busy, setBusy] = useState(false);
  const label = kindLabel(post);

  const hide = async () => {
    setBusy(true);
    try {
      await hidePost(post);
      onClose();
      onRemoved("hidden");
      toast({ title: "Got it. You'll see less like this" });
    } catch {
      setBusy(false);
      toast({ tone: "error", title: "Couldn't hide that post" });
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await deletePost(post);
      onClose();
      onRemoved("deleted");
      toast({ title: `${label} deleted` });
    } catch {
      setBusy(false);
      toast({ tone: "error", title: `Couldn't delete the ${label.toLowerCase()}`, body: "Try again in a moment." });
    }
  };

  if (mode === "delete") {
    return (
      <ConfirmDialog title={`Delete this ${label.toLowerCase()}?`} confirmLabel={`Delete ${label.toLowerCase()}`}
        body="It'll be removed for everyone, including anywhere it was reposted. This can't be undone."
        busy={busy} onConfirm={remove} onClose={onClose} />
    );
  }

  if (mode === "why") {
    return (
      <Dialog title="Why you're seeing this" onClose={onClose} variant="center" size="sm"
        footer={(
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => { onClose(); navigate("/how-mesh-works"); }}>How Mesh works</Button>
            <Button variant="primary" onClick={onClose}>Got it</Button>
          </div>
        )}>
        <ul className="space-y-2">
          {why.map((w) => <li key={w} className="text-body">{w}</li>)}
        </ul>
      </Dialog>
    );
  }

  if (mode === "report") {
    return (
      <ReportDialog target={{ type: "post", id: post.id, authorId: post.authorId }} onClose={onClose}
        report={(t, reason, details) => reportPost(post, reason, details)}
        // Reporting also hides the post for the reporter.
        onReported={() => onRemoved("reported")} />
    );
  }

  return (
    <Dialog title="Post options" onClose={onClose} hideTitle>
      <MenuGroup>
        {/* Circle posts aren't editable (edits would bypass circle limits). */}
        {mine && !post.groupId && onEdit && (
          <MenuItem icon={Pencil} onClick={onEdit}>Edit {label.toLowerCase()}</MenuItem>
        )}
        <MenuItem icon={Link2} onClick={() => { copyLink(post, toast); onClose(); }}>Copy link</MenuItem>
        {!mine && (
          <MenuItem icon={UserRound} onClick={() => { onClose(); openUserProfile(post.authorId); }}>
            View @{post.authorName}'s profile
          </MenuItem>
        )}
        {why && (
          <MenuItem icon={Info} onClick={() => setMode("why")}>Why am I seeing this?</MenuItem>
        )}
        {!mine && !guest && (
          <MenuItem icon={EyeOff} onClick={hide} disabled={busy} description="Hide it and show fewer posts like it">
            Not interested
          </MenuItem>
        )}
        {!mine && !guest && (
          <MenuItem icon={VolumeX} description="Stop seeing their posts without unfollowing. They won't know"
            onClick={() => { onClose(); toggleMute({ id: post.authorId, username: post.authorName }, true); }}>
            Mute @{post.authorName}
          </MenuItem>
        )}
        {!mine && (
          <MenuItem icon={Flag} danger onClick={() => { if (needsAccount("report posts")) onClose(); else setMode("report"); }}>Report post</MenuItem>
        )}
        {(mine || canModerate) && (
          <MenuItem icon={Trash2} danger onClick={() => setMode("delete")}>
            {mine ? `Delete ${label.toLowerCase()}` : "Remove from circle"}
          </MenuItem>
        )}
      </MenuGroup>
    </Dialog>
  );
}
