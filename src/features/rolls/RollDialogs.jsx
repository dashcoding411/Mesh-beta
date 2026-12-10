import { useEffect, useState } from "react";
import {
  Bell, Copy, Download, ExternalLink, Lock, LogOut, MoreHorizontal, Pencil, QrCode, Share2, Sunrise, Trash2, UserMinus,
} from "lucide-react";
import {
  deleteRoll, developLabel, developRollNow, isDeveloped, leaveRoll, onTeam, removeFromRoll, rollGoogleCalendarUrl, rollIcs, rollUrl,
  tsMillis, unsavedShots, updateRoll,
} from "@/data";
import InstallDialog from "@/components/InstallDialog";
import Avatar from "@/components/ui/Avatar";
import Button from "@/components/ui/Button";
import Dialog, { ConfirmDialog } from "@/components/ui/Dialog";
import { Field, Input } from "@/components/ui/Field";
import IconButton from "@/components/ui/IconButton";
import { MenuItem } from "@/components/ui/Menu";
import { useToast } from "@/components/ui/toast-context";
import { enablePush, pushState, remind } from "@/lib/push";
import { navigate } from "@/lib/router";
import { checkName } from "@/lib/safety/moderation";
import { forgetRoll } from "./myRolls";

/** The menu on a roll's page. It opens ManageDialogs, through `onDialog`. */
export function RollMenu({ roll, owner, onChange, onDialog }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [staff, setStaff] = useState(false);
  useEffect(() => { onTeam("content").then(setStaff).catch(() => {}); }, []);
  const developed = isDeveloped(roll);
  const pick = (d) => { setOpen(false); onDialog(d); };
  return (
    <>
      <IconButton icon={MoreHorizontal} label="Roll options" onClick={() => setOpen(true)} />
      {open && (
        <Dialog title="Roll options" onClose={() => setOpen(false)} size="sm">
          <div className="space-y-0.5">
            {(owner || staff) && !developed && (
              <MenuItem icon={Sunrise} onClick={() => pick("develop")}
                description={owner ? "Shooting ends and everyone gets every photo right away" : "Mesh staff, for testing: develops it for everyone right away"}>
                {owner ? "Develop now" : "Develop now (staff)"}
              </MenuItem>
            )}
            {owner && !developed && <MenuItem icon={Pencil} onClick={() => pick("rename")}>Rename</MenuItem>}
            {owner && !developed && (
              <MenuItem icon={Lock} description={roll.open ? "Nobody new can join with the link" : "Anyone with the link can join again"} onClick={async () => {
                setOpen(false);
                try { await updateRoll(roll, { open: !roll.open }); onChange({ ...roll, open: !roll.open }); toast({ title: roll.open ? "Joining closed" : "Joining open" }); }
                catch { toast({ tone: "error", title: "Couldn't change that", body: "Check your connection and try again." }); }
              }}>{roll.open ? "Close joining" : "Open joining"}</MenuItem>
            )}
            {owner && <MenuItem icon={UserMinus} onClick={() => pick("people")}>Remove people</MenuItem>}
            {owner && <MenuItem icon={Trash2} danger onClick={() => pick("delete")}>Delete roll</MenuItem>}
            {!owner && <MenuItem icon={LogOut} danger onClick={() => pick("leave")}>Leave roll</MenuItem>}
          </div>
        </Dialog>
      )}
    </>
  );
}

// A ConfirmDialog that shows when it's working.
function Confirm({ onConfirm, ...rest }) {
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    setBusy(true);
    try { await onConfirm(); } finally { setBusy(false); }
  };
  return <ConfirmDialog busy={busy} onConfirm={confirm} {...rest} />;
}

/** Whichever of the menu's dialogs is open ("develop", "rename", "people", "delete" or "leave"). `people` are members' profiles, by uid. */
export function ManageDialogs({ roll, dialog, onDialog, onChange, people, onDeveloped }) {
  const toast = useToast();
  const close = () => onDialog(null);
  const couldnt = (title) => toast({ tone: "error", title, body: "Check your connection and try again." });
  if (dialog === "develop") {
    return (
      <Confirm title="Develop it now?" confirmLabel="Develop now" onClose={close}
        body="Shooting ends and everyone in the roll gets every photo right away, instead of at the develop time. This can't be undone."
        onConfirm={async () => {
          try { await developRollNow(roll); close(); await onDeveloped?.(); toast({ title: "Developed" }); }
          catch { couldnt("Couldn't develop it"); }
        }} />
    );
  }
  if (dialog === "rename") return <RenameDialog roll={roll} onChange={onChange} onClose={close} />;
  if (dialog === "people") return <PeopleDialog roll={roll} people={people} onChange={onChange} onClose={close} />;
  if (dialog === "delete") {
    return (
      <Confirm title="Delete this roll?" confirmLabel="Delete roll" onClose={close}
        body="Every photo in it goes, for everyone. This can't be undone."
        onConfirm={async () => {
          try { await deleteRoll(roll); forgetRoll(roll.id); toast({ title: "Roll deleted" }); navigate("/rolls", { replace: true }); }
          catch { couldnt("Couldn't delete the roll"); }
        }} />
    );
  }
  if (dialog === "leave") {
    const unsaved = unsavedShots().shots.filter((s) => s.rollId === roll.id).length;
    return (
      <Confirm title="Leave this roll?" confirmLabel="Leave" onClose={close}
        body={isDeveloped(roll)
          ? "You won't be able to see its photos again: a developed roll can't be rejoined. Save the ones you want first. Photos you took stay in it for everyone else."
          : `You won't see its photos when it develops. Shots you've taken stay in it for everyone else${unsaved ? `, except ${unsaved === 1 ? "one" : unsaved} that hasn't saved yet` : ""}.`}
        onConfirm={async () => {
          try { await leaveRoll(roll); forgetRoll(roll.id); navigate("/rolls", { replace: true }); }
          catch { couldnt("Couldn't leave"); }
        }} />
    );
  }
  return null;
}

function RenameDialog({ roll, onChange, onClose }) {
  const [name, setName] = useState(roll.title);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    const title = name.trim();
    const problem = title ? checkName(title).error : "Give it a name.";
    if (problem) { setError(problem); return; }
    setBusy(true);
    try {
      await updateRoll(roll, { title });
      onChange({ ...roll, title });
      onClose();
    } catch (err) {
      setError(err?.code === "permission-denied" ? "That wasn't accepted. Try another name." : "Couldn't rename it. Check your connection.");
      setBusy(false);
    }
  };
  return (
    <Dialog title="Rename roll" onClose={onClose} size="sm"
      footer={<div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" form="rename-roll" variant="primary" loading={busy}>Save</Button></div>}>
      <form id="rename-roll" onSubmit={save}>
        <Field label="Name" error={error} count={name.length} max={60}>
          <Input value={name} maxLength={60} onChange={(e) => { setName(e.target.value); setError(""); }} />
        </Field>
      </form>
    </Dialog>
  );
}

function PeopleDialog({ roll, people, onChange, onClose }) {
  const toast = useToast();
  const [removing, setRemoving] = useState("");
  const others = (roll.members || []).filter((u) => u !== roll.ownerId);
  const remove = async (uid) => {
    setRemoving(uid);
    try { await removeFromRoll(roll, uid); onChange({ ...roll, members: roll.members.filter((m) => m !== uid) }); }
    catch { toast({ tone: "error", title: "Couldn't remove them", body: "Check your connection and try again." }); }
    finally { setRemoving(""); }
  };
  return (
    <Dialog title="People in this roll" onClose={onClose} size="sm">
      {!others.length && <p className="text-callout text-fg-muted">Nobody else has joined yet.</p>}
      <ul className="space-y-1">
        {others.map((uid) => (
          <li key={uid} className="flex min-h-14 items-center gap-3">
            <Avatar profile={people.get(uid) || { username: "?" }} size={36} />
            <span className="min-w-0 flex-1 truncate text-callout">@{people.get(uid)?.username || "someone"}</span>
            <Button size="sm" variant="danger-ghost" loading={removing === uid} disabled={!!removing} onClick={() => remove(uid)}>Remove</Button>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-caption text-fg-subtle">Their photos stay in the roll. You can delete any photo once it develops.</p>
    </Dialog>
  );
}

/** A QR code and link to join a roll. */
export function InviteDialog({ roll, onClose }) {
  const toast = useToast();
  const [qr, setQr] = useState("");
  const url = rollUrl(roll.id);
  useEffect(() => {
    let live = true;
    import("qrcode").then((m) => (m.default || m).toDataURL(url, { margin: 1, width: 560, errorCorrectionLevel: "M", color: { dark: "#111114", light: "#ffffff" } }))
      .then((d) => { if (live) setQr(d); }).catch(() => {});
    return () => { live = false; };
  }, [url]);
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: roll.title, text: `Join my roll on Mesh: ${roll.title}`, url });
      else { await navigator.clipboard.writeText(url); toast({ title: "Link copied" }); }
    } catch { /* dismissed */ }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast({ title: "Link copied" }); } catch { toast({ tone: "error", title: "Couldn't copy" }); } };
  return (
    <Dialog title="Invite people" onClose={onClose} size="sm">
      <p className="text-callout text-fg-muted">
        {roll.open
          ? "Anyone with the link can join until it develops, or until you close joining. Let people scan this:"
          : "Joining is closed for this roll, so nobody new can join until whoever started it opens it again."}
      </p>
      <div className="mx-auto mt-4 w-full max-w-[280px] rounded-card bg-white p-3">
        {qr ? <img src={qr} alt={`QR code to join ${roll.title}`} className="block w-full" /> : <span className="block aspect-square w-full" />}
      </div>
      <p className="mt-2 flex items-center justify-center gap-1.5 text-caption text-fg-subtle"><QrCode size={14} aria-hidden="true" /> Scan with a phone camera</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button variant="primary" icon={Share2} onClick={share}>Share link</Button>
        <Button icon={Copy} onClick={copy}>Copy link</Button>
      </div>
    </Dialog>
  );
}

/** A notification or calendar reminder for when a roll develops. */
export function RemindDialog({ roll, onClose }) {
  const toast = useToast();
  const [push, setPush] = useState(null);
  const [busy, setBusy] = useState(false);
  const [install, setInstall] = useState(false);
  useEffect(() => { pushState().then(setPush).catch(() => setPush("unsupported")); }, []);
  const notifyMe = async () => {
    setBusy(true);
    try {
      const s = await enablePush();
      setPush(s);
      if (s === "on" && await remind("roll", roll.id)) { toast({ title: "You'll get a notification", body: `When it develops, ${developLabel(tsMillis(roll.developAt))}.` }); onClose(); }
      if (s === "install") setInstall(true);
    } catch { toast({ tone: "error", title: "Couldn't turn on notifications" }); }
    finally { setBusy(false); }
  };
  const download = () => {
    const blob = new Blob([rollIcs(roll)], { type: "text/calendar;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = "roll-develops.ics";
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };
  return (
    <Dialog title="Remind me when it develops" onClose={onClose} size="sm">
      {push === "on" ? (
        <p className="flex items-start gap-2 rounded-control bg-accent-soft p-3 text-callout text-fg">
          <Bell size={16} className="mt-0.5 shrink-0 text-accent-text" aria-hidden="true" /> Notifications are on: this phone will tell you when it develops, {developLabel(tsMillis(roll.developAt))}.
        </p>
      ) : push === "off" || push === "install" ? (
        <Button variant="primary" full icon={Bell} loading={busy} onClick={push === "install" ? () => setInstall(true) : notifyMe}>
          {push === "install" ? "Add Mesh to your home screen to get notified" : "Notify me on this phone"}
        </Button>
      ) : null}
      <p className="mt-4 text-callout text-fg-muted">Or add it to your calendar, and your calendar will remind you {developLabel(tsMillis(roll.developAt))}.</p>
      <div className="mt-3 grid gap-2">
        <a href={rollGoogleCalendarUrl(roll)} target="_blank" rel="noopener noreferrer"
          className="press inline-flex min-h-11 items-center justify-center gap-2 rounded-control border border-line-strong px-4 text-callout font-semibold hover:bg-surface-2">
          Google Calendar <ExternalLink size={14} aria-hidden="true" /><span className="sr-only">(opens in a new tab)</span>
        </a>
        <Button icon={Download} onClick={download}>Apple, Outlook and others</Button>
      </div>
      {install && <InstallDialog reason="On iPhone, Mesh can only send notifications once it's on your home screen." onClose={() => setInstall(false)} />}
    </Dialog>
  );
}
