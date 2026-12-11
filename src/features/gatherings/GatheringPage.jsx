import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft, MapPin, Ticket, ExternalLink, Globe, Lock, Users, Check, Heart, Trash2, UserPlus, Pencil,
  CalendarX2, Megaphone, MessageSquare, X, Search as SearchIcon, Blend, CalendarPlus, Share2, Download,
  ImagePlus, Images, Aperture, ChevronRight,
} from "lucide-react";
import {
  fetchEvent, fetchMyRsvps, setRsvp, RSVP_OPTIONS, fetchGuestList, fetchEventPosts, addEventPost,
  deleteEventPost, toggleEventPostLike, fetchAnnouncements, updateEvent, deleteEvent, inviteToEvent,
  uninviteFromEvent, searchUsers, canPostInEvent, isEventFull, fetchGroupById, openUserProfile, me,
  eventIcs, googleCalendarUrl, eventUrl, fetchFriendsGoing, fetchMutuals, friendsGoingLabel, fetchProfiles,
  photosOpen, canAddEventPhotos, fetchEventPhotos, addEventPhotos, deleteEventPhoto, MAX_PHOTOS_AT_ONCE, PHOTOS_OPEN_DAYS,
  fetchRoll, startGatheringRoll, isDeveloped, developLabel, tsMillis,
} from "@/data";
import { validateText } from "@/lib/validate";
import { checkContent } from "@/lib/safety/moderation";
import { goBack, navigate } from "@/lib/router";
import { followLink } from "@/lib/links";
import { shortTime, fullTime, isoTime, plural } from "@/lib/format";
import { useShell } from "@/app/shell/ShellContext";
import Tabs from "@/components/ui/Tabs";
import MediaImg from "@/components/ui/MediaImg";
import Lightbox from "@/components/ui/Lightbox";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import Badge from "@/components/ui/Badge";
import Avatar from "@/components/ui/Avatar";
import RichText from "@/components/ui/RichText";
import Dialog, { ConfirmDialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Field";
import { EmptyState, Skeleton, InlineMessage } from "@/components/ui/States";
import { useToast } from "@/components/ui/toast-context";
import { usePageTitle } from "@/lib/hooks/usePageTitle";
import { DateBlock, GatheringForm } from "./Events";
import MentionTextarea from "@/components/ui/MentionTextarea";

const STATUS_LABEL = { going: "Going", interested: "Interested", maybe: "Maybe", cant: "Can't go" };

export default function GatheringPage({ eventId }) {
  const toast = useToast();
  const [event, setEvent] = useState(undefined);
  usePageTitle(event?.title || null, 1);
  const [circle, setCircle] = useState(null);
  const [status, setStatus] = useState(null);
  const [tab, setTab] = useState(() => (new URLSearchParams(window.location.search).get("tab") === "photos" ? "photos" : "discussion"));
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(null); // "edit" | "invite" | "delete"
  const { needsAccount } = useShell();

  const load = useCallback(async () => {
    const ev = await fetchEvent(eventId).catch(() => null);
    setEvent(ev);
    if (!ev) return;
    fetchMyRsvps([ev.id]).then((m) => setStatus(m.get(ev.id) || null)).catch(() => {});
    if (ev.groupId) fetchGroupById(ev.groupId).then(setCircle).catch(() => {});
  }, [eventId]);

  useEffect(() => { (async () => { await load(); })(); }, [load]);

  if (event === undefined) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto" role="status" aria-label="Loading gathering">
        <div className="mx-auto max-w-3xl space-y-4 px-4 pt-6 md:px-6">
          <Skeleton className="h-8 w-2/3" /><Skeleton className="h-4 w-1/3" /><Skeleton className="h-40 !rounded-card" />
        </div>
      </div>
    );
  }
  if (event === null) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <EmptyState icon={CalendarX2} title="This gathering isn't available"
          body="It may have been cancelled, or it's private and you haven't been invited."
          action={<Button onClick={() => goBack("/circles?view=gatherings")}>Back to gatherings</Button>} />
      </div>
    );
  }

  const date = event.startsAt?.toDate ? event.startsAt.toDate() : null;
  const past = date && date < new Date();
  const started = !!date && date <= new Date();
  const isHost = event.hostId === me();
  const full = isEventFull(event);
  const options = RSVP_OPTIONS[event.privacy === "private" ? "private" : "public"];

  const reply = async (next) => {
    if (busy || needsAccount("reply to gatherings")) return;
    if (next === "going" && full && status !== "going") {
      return toast({ tone: "info", title: "This gathering is full", body: "Going is closed. You can still reply Interested or Maybe." });
    }
    setBusy(true);
    const prev = status;
    try {
      const result = await setRsvp(event, prev, next);
      setStatus(result);
      const change = (s, d) => (s === "going" ? { goingCount: (event.goingCount || 0) + d } : s === "interested" ? { interestedCount: (event.interestedCount || 0) + d } : {});
      setEvent((e) => ({ ...e, ...(prev ? change(prev, -1) : {}), ...(result ? change(result, 1) : {}) }));
    } catch (err) {
      console.error(err);
      toast({ tone: "error", title: err?.code === "permission-denied" ? "That reply wasn't accepted" : "Couldn't save your reply",
        body: err?.code === "permission-denied" ? "The gathering may have just filled up." : "Check your connection and try again." });
      load();
    } finally { setBusy(false); }
  };

  return (
    <div data-scroll className="min-h-0 flex-1 overflow-y-auto">
      <header className="sticky top-0 z-nav flex h-14 items-center gap-2 border-b border-line bg-canvas/90 px-2 pt-safe backdrop-blur glass-solid">
        <IconButton icon={ArrowLeft} label="Back" onClick={() => goBack(event.groupId ? `/circles/${event.groupId}` : "/circles?view=gatherings")} />
        <p className="min-w-0 flex-1 truncate text-callout font-semibold">{event.title}</p>
        <IconButton icon={Share2} label="Share invite" onClick={() => shareGathering(event, toast)} />
        {isHost && <IconButton icon={Pencil} label="Edit gathering" onClick={() => setDialog("edit")} />}
      </header>

      <div className="mx-auto max-w-3xl px-4 pb-16 pt-6 md:px-6">
        <Poster event={event} />
        <div className="flex gap-4">
          <DateBlock date={date} size={64} />
          <div className="min-w-0 flex-1">
            <p className="text-callout font-semibold text-accent-text">
              {date ? date.toLocaleString(undefined, { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }) : "Date to be confirmed"}
            </p>
            <h1 className="mt-1 font-display text-title-1">{event.title}</h1>
            {event.location && <p className="mt-1 flex items-center gap-1.5 text-callout text-fg-muted"><MapPin size={15} aria-hidden="true" />{event.location}</p>}
          </div>
        </div>

        <ul className="mt-4 flex flex-wrap gap-1.5">
          <li><Badge tone={event.privacy === "private" ? "warning" : "neutral"} icon={event.privacy === "private" ? Lock : Globe}>{event.privacy === "private" ? "Private" : "Public"}</Badge></li>
          <li><Badge icon={Users}>{event.capacity ? `${event.goingCount || 0} of ${event.capacity} going` : `${event.goingCount || 0} going`}</Badge></li>
          {event.privacy !== "private" && (event.interestedCount || 0) > 0 && <li><Badge>{event.interestedCount} interested</Badge></li>}
          {full && !past && <li><Badge tone="danger">Full</Badge></li>}
          {past && <li><Badge>Past</Badge></li>}
          {event.guestPosting === "host" && <li><Badge icon={Megaphone}>Host posts only</Badge></li>}
        </ul>
        <FriendsGoing event={event} />

        <p className="mt-3 text-caption text-fg-subtle">
          Hosted by{" "}
          <button type="button" onClick={() => openUserProfile(event.hostId)} className="font-semibold text-fg-muted hover:underline">
            {isHost ? "you" : `@${event.hostName}`}
          </button>
          {circle && <> in <button type="button" onClick={() => navigate(`/circles/${circle.id}`)} className="inline-flex items-center gap-1 font-semibold text-fg-muted hover:underline"><Blend size={12} aria-hidden="true" />{circle.name}</button></>}
        </p>

        {event.description && <RichText text={event.description} className="mt-4 text-body text-fg" />}

        {!past && (
          <div className="mt-5 rounded-card border border-line bg-surface p-4">
            <p className="mb-3 text-callout font-semibold">{isHost ? "You're hosting" : status ? `You replied ${STATUS_LABEL[status]}` : "Are you going?"}</p>
            {!isHost && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Your reply">
                {options.map((o) => {
                  const closed = o.id === "going" && full && status !== "going";
                  return (
                    <Button key={o.id} size="sm" variant={status === o.id ? "primary" : "secondary"} disabled={busy}
                      icon={status === o.id ? Check : undefined} aria-pressed={status === o.id}
                      aria-disabled={closed || undefined} className={closed ? "opacity-50" : ""}
                      onClick={() => reply(o.id)}>
                      {closed ? "Going (full)" : o.label}
                    </Button>
                  );
                })}
              </div>
            )}
            {isHost && (
              <div className="flex flex-wrap gap-2">
                {event.privacy === "private" && <Button size="sm" icon={UserPlus} onClick={() => setDialog("invite")}>Invite people</Button>}
                <Button size="sm" icon={Pencil} onClick={() => setDialog("edit")}>Edit</Button>
                <Button size="sm" variant="danger-ghost" icon={Trash2} onClick={() => setDialog("delete")}>Cancel gathering</Button>
              </div>
            )}
          </div>
        )}

        {!past && <CalendarButtons event={event} />}

        <GatheringRoll event={event} isHost={isHost} onStarted={(rollId) => setEvent((e) => ({ ...e, rollId }))} />

        {event.ticketUrl && (
          <a href={event.ticketUrl} target="_blank" rel="noopener noreferrer nofollow ugc" onClick={(e) => followLink(event.ticketUrl, e)}
            className="press mt-4 inline-flex min-h-11 items-center gap-2 rounded-control border border-line-strong px-4 text-callout font-semibold text-accent-text hover:bg-surface-2">
            <Ticket size={16} aria-hidden="true" /> Get tickets <ExternalLink size={13} aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        )}

        <Tabs variant="underline" label="Gathering" value={tab} onChange={setTab} className="mt-6"
          tabs={[{ id: "discussion", label: "Discussion" }, { id: "guests", label: "Guests" }, { id: "photos", label: "Photos" }]} />
        <div role="tabpanel" className="pt-5">
          {tab === "photos"
            ? <Photos event={event} status={status} started={started} />
            : tab === "guests"
              ? <Guests event={event} isHost={isHost} status={status} />
              : <Discussion event={event} status={status} />}
        </div>
      </div>

      {dialog === "edit" && (
        <GatheringForm title="Edit gathering" submitLabel="Save changes" initial={event} groupId={event.groupId} onClose={() => setDialog(null)}
          onSubmit={async (fields, { roll }) => {
            await updateEvent(event.id, fields);
            const r = roll ? await startGatheringRoll({ ...event, ...fields }).catch(() => null) : null;
            setEvent((e) => ({ ...e, ...fields, ...(r ? { rollId: r.id } : {}) }));
            setDialog(null);
            toast({ title: "Gathering updated", body: r ? "Its roll is ready. Send people the link from the gathering." : undefined });
          }} />
      )}
      {dialog === "invite" && <InviteDialog event={event} onClose={() => setDialog(null)} onChange={(invitees) => setEvent((e) => ({ ...e, invitees }))} />}
      {dialog === "delete" && (
        <ConfirmDialog title="Cancel this gathering?" confirmLabel="Cancel gathering"
          body="It'll disappear for everyone, along with its discussion. This can't be undone."
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            try {
              await deleteEvent(event.id, event);
              toast({ title: "Gathering cancelled" });
              navigate(event.groupId ? `/circles/${event.groupId}` : "/circles?view=gatherings", { replace: true });
            } catch { toast({ tone: "error", title: "Couldn't cancel the gathering" }); }
          }} />
      )}
    </div>
  );
}

function Discussion({ event, status }) {
  const { profile, needsAccount } = useShell();
  const toast = useToast();
  const [posts, setPosts] = useState(null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const isHost = event.hostId === me();
  const allowed = canPostInEvent(event, status);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetchEventPosts(event.id).catch(() => []),
      fetchAnnouncements(event.id).catch(() => []),
    ]).then(([list, legacy]) => {
      if (cancelled) return;
      const old = legacy.map((a) => ({ ...a, legacy: true, likedBy: [], authorDisplayName: a.authorName }));
      const at = (p) => p.createdAt?.toMillis?.() || 0;
      setPosts([...list, ...old].sort((a, b) => at(b) - at(a)));
    });
    return () => { cancelled = true; };
  }, [event.id]);

  const submit = async (e) => {
    e.preventDefault();
    if (needsAccount("post in gatherings")) return;
    const v = validateText(text, 1000, "Post");
    if (v.error) return setError(v.error);
    if (!v.text) return;
    const mod = checkContent(v.text, { key: "gathering-post", skipCooldown: true });
    if (mod.error) return setError(mod.error);
    setBusy(true);
    setError("");
    try {
      const post = await addEventPost(event.id, v.text);
      setPosts((prev) => [post, ...(prev || [])]);
      setText("");
    } catch (err) {
      setError(err?.code === "permission-denied"
        ? "You can't post here right now. Reply to the gathering first, or the host may have made it host-only."
        : "Couldn't post. Check your connection. Your words are still here.");
    } finally { setBusy(false); }
  };

  const like = async (p) => {
    const liked = (p.likedBy || []).includes(me());
    const next = liked ? p.likedBy.filter((u) => u !== me()) : [...(p.likedBy || []), me()];
    setPosts((prev) => prev.map((x) => (x.id === p.id ? { ...x, likedBy: next } : x)));
    try { await toggleEventPostLike(event.id, p, liked); }
    catch {
      setPosts((prev) => prev.map((x) => (x.id === p.id ? { ...x, likedBy: p.likedBy } : x)));
      toast({ tone: "error", title: "Couldn't update your like" });
    }
  };

  const remove = async (p) => {
    const before = posts;
    setPosts((prev) => prev.filter((x) => x.id !== p.id));
    try { await deleteEventPost(event.id, p.id); toast({ title: "Post deleted" }); }
    catch { setPosts(before); toast({ tone: "error", title: "Couldn't delete that post" }); }
  };

  const reason = event.guestPosting === "host" && !isHost
    ? "Only the host posts here. You can still like posts."
    : "Reply Going, Interested or Maybe to join the discussion.";

  return (
    <div className="space-y-4">
      {allowed ? (
        <form onSubmit={submit} className="group rounded-card border border-line bg-surface p-4">
          <div className="flex gap-3">
            <Avatar profile={profile} size={36} />
            <div className="min-w-0 flex-1">
              <label htmlFor="gathering-post" className="sr-only">Post to the gathering</label>
              <MentionTextarea id="gathering-post" autoGrow rows={1} maxRows={6} value={text} maxLength={1000}
                onChange={(e) => { setText(e.target.value); if (error) setError(""); }}
                placeholder={isHost ? "Post an update for your guests…" : "Say something to everyone coming…"}
                aria-describedby="gathering-post-error"
                className="!border-transparent !bg-transparent !px-0 !py-1.5 hover:!border-transparent focus:!ring-0" />
              <div aria-live="polite" className="mt-1"><InlineMessage id="gathering-post-error">{error}</InlineMessage></div>
              <div className="mt-2 flex justify-end border-t border-line pt-2 transition-colors group-focus-within:border-accent-text">
                <Button type="submit" variant="primary" size="sm" loading={busy} disabled={!text.trim()}>Post</Button>
              </div>
            </div>
          </div>
        </form>
      ) : (
        <p className="flex items-start gap-2 rounded-card border border-line bg-surface p-4 text-callout text-fg-muted">
          <MessageSquare size={18} className="mt-0.5 shrink-0" aria-hidden="true" /> {reason}
        </p>
      )}

      {posts === null && <div className="space-y-3">{[0, 1].map((i) => <Skeleton key={i} className="h-24 !rounded-card" />)}</div>}
      {posts?.length === 0 && (
        <EmptyState compact icon={MessageSquare} title="No posts yet"
          body={null} />
      )}
      {posts?.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
          {posts.map((p) => {
            const liked = (p.likedBy || []).includes(me());
            const fromHost = p.authorId === event.hostId;
            return (
              <li key={p.id} className="flex gap-3 p-4">
                <button type="button" onClick={() => openUserProfile(p.authorId)} className="h-fit shrink-0" aria-label={`@${p.authorName}'s profile`}>
                  <Avatar profile={{ username: p.authorName, name: p.authorDisplayName, photoURL: p.authorPhoto }} size={36} />
                </button>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-baseline gap-x-1.5">
                    <span className="text-callout font-semibold">{p.authorDisplayName || `@${p.authorName}`}</span>
                    {fromHost && <Badge tone="accent">Host</Badge>}
                    <time dateTime={isoTime(p.createdAt)} title={fullTime(p.createdAt)} className="text-caption text-fg-subtle">{shortTime(p.createdAt)}</time>
                  </p>
                  <RichText text={p.text} className="mt-1 text-callout text-fg" />
                  {!p.legacy && (
                    <div className="-ml-2.5 mt-1 flex items-center">
                      <IconButton icon={Heart} label={liked ? "Unlike" : "Like"} pressed={liked} activeClass="text-like"
                        count={(p.likedBy || []).length} countNoun="like" size={17} onClick={() => like(p)} />
                      {(p.authorId === me() || event.hostId === me()) && (
                        <IconButton icon={Trash2} label="Delete post" size={16} className="ml-auto" onClick={() => remove(p)} />
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// The gathering's roll: the host starts it; everyone who can see the gathering can join.
function GatheringRoll({ event, isHost, onStarted }) {
  const toast = useToast();
  // Undefined until it's known, and null if it's been deleted.
  const [roll, setRoll] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());
  useEffect(() => {
    if (event.rollId) fetchRoll(event.rollId).then(setRoll).catch(() => {});
  }, [event.rollId]);
  const recent = now < tsMillis(event.startsAt) + 86400000;

  if (!event.rollId) {
    if (!isHost || !recent) return null;
    const start = async () => {
      setBusy(true);
      try {
        const r = await startGatheringRoll(event);
        onStarted(r.id);
        navigate(`/rolls/${r.id}?invite=1`);
      } catch { toast({ tone: "error", title: "Couldn't start the roll" }); setBusy(false); }
    };
    return (
      <div className="mt-4 flex items-center gap-3 rounded-card border border-dashed border-field p-4">
        <Aperture size={22} className="shrink-0 text-accent-text" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-callout font-semibold">Start a roll for it</span>
          <span className="block text-caption text-fg-muted">Develops at 9am the next day</span>
        </span>
        <Button size="sm" variant="primary" loading={busy} onClick={start}>Start</Button>
      </div>
    );
  }
  if (roll === null) return null;
  const developed = isDeveloped(roll, now);
  return (
    <button type="button" onClick={() => navigate(`/rolls/${event.rollId}`)}
      className="press mt-4 flex w-full items-center gap-3 rounded-card bg-[#111114] p-4 text-left text-white">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#ff9b2f] text-black"><Aperture size={22} aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-callout font-semibold">{developed ? "The roll has developed" : "There's a roll for this"}</span>
        <span className="block text-caption text-white/70">
          {!roll ? "A shared camera for everyone coming"
            : developed ? `${roll.photoCount || 0} shots from the night` : `${roll.photoCount || 0} shots so far · develops ${developLabel(tsMillis(roll.developAt))}`}
        </span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-white/60" aria-hidden="true" />
    </button>
  );
}

/**
 * The gathering's poster across the top. A tall or very wide one sits in a
 * frame no taller than 4:5 and no wider than 2:1, on a blurred copy of
 * itself, so it never pushes the details off the screen; tap for all of it.
 */
export function Poster({ event }) {
  const [open, setOpen] = useState(false);
  if (!event.posterUrl) return null;
  const ratio = event.posterWidth > 0 && event.posterHeight > 0 ? event.posterWidth / event.posterHeight : 4 / 5;
  const frame = Math.min(2, Math.max(4 / 5, ratio));
  const alt = `Poster for ${event.title}`;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`${alt}. Open it full size`}
        style={{ aspectRatio: frame }}
        className="press relative mb-5 block max-h-[min(70vh,560px)] w-full overflow-hidden rounded-card bg-surface-2">
        {Math.abs(frame - ratio) > 0.01 && (
          <MediaImg src={event.posterUrl} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full scale-110 object-cover opacity-50 blur-2xl" />
        )}
        <MediaImg src={event.posterUrl} alt={alt} className="relative h-full w-full object-contain" placeholderClass="h-full w-full" />
      </button>
      {open && <Lightbox src={event.posterUrl} alt={alt} onClose={() => setOpen(false)} />}
    </>
  );
}

// Friends (people you follow who follow you back) who replied Going, when the guest list is shown.
function FriendsGoing({ event }) {
  const { following } = useShell();
  const [friends, setFriends] = useState([]);
  const [photos, setPhotos] = useState(new Map());

  useEffect(() => {
    let live = true;
    fetchMutuals(following).then((mutual) => fetchFriendsGoing([event], mutual)).then(async (m) => {
      const list = m.get(event.id) || [];
      if (!live) return;
      setFriends(list);
      if (list.length) setPhotos(await fetchProfiles(list.slice(0, 3).map((f) => f.id)).catch(() => new Map()));
    }).catch(() => {});
    return () => { live = false; };
  }, [event, following]);

  if (!friends.length) return null;
  return (
    <p className="mt-3 flex items-center gap-2 text-caption font-medium text-fg-muted">
      <span className="flex -space-x-2" aria-hidden="true">
        {friends.slice(0, 3).map((f) => (
          <span key={f.id} className="rounded-full ring-2 ring-canvas"><Avatar profile={photos.get(f.id) || { username: f.username }} size={22} /></span>
        ))}
      </span>
      {friendsGoingLabel(friends)}
    </p>
  );
}

// Photos: the host's any time, and from the day, shared by people who went.
function Photos({ event, status, started }) {
  const toast = useToast();
  const [photos, setPhotos] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState("");
  const [viewing, setViewing] = useState(null);
  const fileRef = useRef(null);
  const canAdd = canAddEventPhotos(event, status);
  const open = photosOpen(event);
  const isHost = event.hostId === me();

  useEffect(() => {
    fetchEventPhotos(event.id).then(setPhotos).catch(() => setPhotos([]));
  }, [event.id]);

  const add = async (e) => {
    const files = [...(e.target.files || [])].filter((f) => f.type.startsWith("image/"));
    e.target.value = "";
    if (!files.length) return;
    if (files.length > MAX_PHOTOS_AT_ONCE) toast({ tone: "info", title: `Adding the first ${MAX_PHOTOS_AT_ONCE}`, body: "Add the rest in another go." });
    setError("");
    setProgress(0);
    try {
      const added = await addEventPhotos(event.id, files, setProgress);
      setPhotos((prev) => [...added, ...(prev || [])]);
      toast({ title: added.length === 1 ? "Photo added" : `${added.length} photos added` });
    } catch (err) {
      setError(err?.name === "UnsafeImageError" || err?.message?.startsWith("You're uploading")
        ? err.message
        : err?.code === "permission-denied"
          ? started ? "Only the host and people who went can add photos." : "Until it starts, only the host can add photos."
          : "Couldn't add the photos. Check your connection and try again.");
    } finally { setProgress(null); }
  };

  const remove = async (p) => {
    try {
      await deleteEventPhoto(event.id, p);
      setPhotos((prev) => prev.filter((x) => x.id !== p.id));
      setViewing(null);
      toast({ title: "Photo removed" });
    } catch { toast({ tone: "error", title: "Couldn't remove that photo" }); }
  };

  return (
    <div className="space-y-4">
      {canAdd ? (
        <div className="rounded-card border border-line bg-surface p-4">
          <p className="text-callout font-semibold">{started ? "Share photos from the day" : "Add photos for your guests"}</p>
          {!started && <p className="mt-1 text-caption text-fg-muted">The place, a flyer, or last time. People going can add theirs once it starts.</p>}
          <Button size="sm" variant="primary" icon={ImagePlus} className="mt-3" loading={progress !== null} onClick={() => fileRef.current?.click()}>
            {progress !== null ? `Adding ${progress}%` : "Add photos"}
          </Button>
          <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={add} tabIndex={-1} aria-hidden="true" />
          <div aria-live="polite" className="mt-2"><InlineMessage>{error}</InlineMessage></div>
        </div>
      ) : !isHost && (open || !started) && (
        <p className="flex items-start gap-2 rounded-card border border-line bg-surface p-4 text-callout text-fg-muted">
          <Images size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          {started
            ? `People who went can add photos here for ${PHOTOS_OPEN_DAYS} days after it starts.`
            : "Once it starts, everyone going can add photos from the day here."}
        </p>
      )}

      {photos === null && <div className="grid grid-cols-3 gap-1.5">{[0, 1, 2].map((i) => <Skeleton key={i} className="aspect-square !rounded-control" />)}</div>}
      {photos?.length === 0 && (
        <EmptyState compact icon={Images} title="No photos yet"
          body={null} />
      )}
      {photos?.length > 0 && (
        <ul className="grid grid-cols-3 gap-1.5" aria-label="Photos">
          {photos.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => setViewing(p)} aria-label={`Photo by @${p.authorName}`}
                className="press block aspect-square w-full overflow-hidden rounded-control bg-surface-2">
                <MediaImg src={p.url} alt="" loading="lazy" className="h-full w-full object-cover" placeholderClass="h-full w-full" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {viewing && (
        <Dialog title={`Photo by @${viewing.authorName}`} onClose={() => setViewing(null)} variant="center" size="lg">
          <MediaImg src={viewing.url} alt={`Photo from ${event.title} by @${viewing.authorName}`}
            className="max-h-[70vh] w-full rounded-control object-contain" placeholderClass="aspect-[4/3] w-full rounded-control" />
          <div className="mt-3 flex items-center gap-3">
            <button type="button" onClick={() => openUserProfile(viewing.authorId)} className="text-callout font-semibold hover:underline">@{viewing.authorName}</button>
            <time dateTime={isoTime(viewing.createdAt)} className="text-caption text-fg-subtle">{shortTime(viewing.createdAt)}</time>
            {(viewing.authorId === me() || isHost) && (
              <Button size="sm" variant="danger-ghost" icon={Trash2} className="ml-auto" onClick={() => remove(viewing)}>Remove</Button>
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}

function Guests({ event, isHost, status }) {
  const [guests, setGuests] = useState(null);
  const visible = event.showGuestList || isHost;

  useEffect(() => {
    if (!visible) return;
    fetchGuestList(event.id).then(setGuests).catch(() => setGuests([]));
  }, [event.id, visible]);

  if (!visible) {
    return (
      <EmptyState compact icon={Lock} title="The guest list is private"
        body={status ? `The host keeps it to themselves. You replied ${STATUS_LABEL[status]}.` : "The host keeps it to themselves."} />
    );
  }
  if (guests === null) return <Skeleton className="h-24 !rounded-card" />;
  if (!guests.length) return <EmptyState compact icon={Users} title="Nobody has replied yet" />;

  const groups = ["going", "interested", "maybe", "cant"]
    .map((s) => ({ s, people: guests.filter((g) => g.status === s) }))
    .filter((g) => g.people.length);

  return (
    <div className="space-y-5">
      {groups.map(({ s, people }) => (
        <section key={s} aria-label={STATUS_LABEL[s]}>
          <h2 className="mb-2 text-label font-semibold uppercase tracking-wider text-fg-subtle">{STATUS_LABEL[s]} · {people.length}</h2>
          <ul className="flex flex-wrap gap-2">
            {people.map((g) => (
              <li key={g.id}>
                <button type="button" onClick={() => openUserProfile(g.id)}
                  className="press inline-flex min-h-10 items-center gap-2 rounded-full bg-surface-2 py-1 pl-1 pr-3 text-caption font-medium hover:bg-surface-3">
                  <Avatar profile={{ username: g.username || "?" }} size={28} />
                  {g.id === me() ? "You" : `@${g.username || "guest"}`}
                  {g.id === event.hostId && <span className="text-accent-text">· host</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function InviteDialog({ event, onClose, onChange }) {
  const toast = useToast();
  const [term, setTerm] = useState("");
  const [results, setResults] = useState([]);
  const [invitees, setInvitees] = useState(event.invitees || []);
  const [names, setNames] = useState({});

  useEffect(() => {
    const t = setTimeout(async () => {
      if (term.trim().length >= 1) {
        const users = await searchUsers(term).catch(() => []);
        setResults(users.filter((u) => u.id !== me()));
      } else setResults([]);
    }, 250);
    return () => clearTimeout(t);
  }, [term]);

  const invite = async (u) => {
    try {
      await inviteToEvent(event.id, [u]);
      const next = [...new Set([...invitees, u.id])];
      setInvitees(next);
      setNames((n) => ({ ...n, [u.id]: u.username }));
      onChange(next);
      toast({ title: `Invited @${u.username}` });
    } catch { toast({ tone: "error", title: "Couldn't send that invite" }); }
  };

  const uninvite = async (uid) => {
    try {
      await uninviteFromEvent(event.id, uid);
      const next = invitees.filter((x) => x !== uid);
      setInvitees(next);
      onChange(next);
    } catch { toast({ tone: "error", title: "Couldn't remove that invite" }); }
  };

  return (
    <Dialog title="Invite people" onClose={onClose}>
      <label htmlFor="invite-search" className="sr-only">Search by handle</label>
      <div className="relative">
        <SearchIcon size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
        <Input id="invite-search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search by handle" autoCapitalize="none" className="!pl-10" />
      </div>
      <ul className="mt-3 space-y-1">
        {results.map((u) => {
          const already = invitees.includes(u.id);
          return (
            <li key={u.id} className="flex min-h-14 items-center gap-3 rounded-control px-2">
              <Avatar profile={u} size={36} />
              <span className="min-w-0 flex-1 truncate text-callout">@{u.username}</span>
              <Button size="sm" variant={already ? "ghost" : "primary"} disabled={already} icon={already ? Check : UserPlus} onClick={() => invite(u)}>
                {already ? "Invited" : "Invite"}
              </Button>
            </li>
          );
        })}
      </ul>
      {invitees.length > 0 && (
        <>
          <p className="mb-2 mt-5 text-label font-semibold uppercase tracking-wider text-fg-subtle">Invited · {plural(invitees.length, "person", "people")}</p>
          <ul className="flex flex-wrap gap-2">
            {invitees.map((uid) => (
              <li key={uid}>
                <button type="button" onClick={() => uninvite(uid)} aria-label={`Remove invite for ${names[uid] ? `@${names[uid]}` : "this person"}`}
                  className="press inline-flex min-h-9 items-center gap-1.5 rounded-full bg-surface-2 px-3 text-caption hover:bg-surface-3">
                  {names[uid] ? `@${names[uid]}` : "Invited guest"} <X size={13} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Dialog>
  );
}

// Public gatherings are viewable signed out; private ones need an invite.
async function shareGathering(event, toast) {
  const url = eventUrl(event.id);
  try {
    if (navigator.share) await navigator.share({ title: event.title, url });
    else {
      await navigator.clipboard.writeText(url);
      toast({ title: "Invite link copied",
        body: event.privacy === "public" ? "Anyone with it can see the gathering, even without a Mesh account." : "Only people you've invited can open it." });
    }
  } catch { /* dismissed */ }
}

export function CalendarButtons({ event }) {
  const download = () => {
    const blob = new Blob([eventIcs(event)], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(event.title || "gathering").replace(/[^a-z0-9]+/gi, "-").slice(0, 40)}.ics`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <span className="flex items-center gap-1.5 text-caption font-semibold text-fg-muted"><CalendarPlus size={15} aria-hidden="true" /> Add to calendar</span>
      <a href={googleCalendarUrl(event)} target="_blank" rel="noopener noreferrer"
        className="press inline-flex min-h-9 items-center gap-1.5 rounded-[10px] border border-line-strong px-3 text-callout font-semibold text-fg hover:bg-surface-2">
        Google Calendar <ExternalLink size={13} aria-hidden="true" /><span className="sr-only">(opens in a new tab)</span>
      </a>
      <Button size="sm" icon={Download} onClick={download}>Apple, Outlook and others</Button>
    </div>
  );
}
