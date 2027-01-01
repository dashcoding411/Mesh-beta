/* eslint-disable react-refresh/only-export-components -- drawn once by shoot.mjs, never hot-reloaded */
// What's on the phone in the intro (src/features/onboarding/Welcome.jsx), one
// screen per section, 300 x 650. They're pictures of Mesh with the app's own
// colours, icons and wording, a little larger than life so they can be read on
// a phone that's itself the size of a thumb. shoot.mjs turns them into images.
// The people, posts and stories are made up. The photos are free to use:
// see photos/README.txt.
import {
  Aperture, ArrowLeft, Bell, Bookmark, BrickWall, CalendarDays, Check, CheckCheck, ChevronRight, Ellipsis, Heart, House, Image, Info, Landmark,
  MapPin, Menu, MessageCircle, Mic, Newspaper, Phone, Play, Repeat2, ScrollText, Search, Send, SwitchCamera, UserPlus, Users, Video, Volume2, X, Zap,
} from "lucide-react";
import { LogoMark } from "@/components/ui/LogoMark";
import SevenSeg from "@/features/rolls/SevenSeg";
import racface from "./photos/racface.jpg";
import racwide from "./photos/racwide.jpg";
import catface from "./photos/catface.jpg";
import cateye from "./photos/cateye.jpg";
import coffee from "./photos/coffee.jpg";
import grass from "./photos/grass.jpg";
import brick from "./photos/brick.jpg";
import gravel from "./photos/gravel.jpg";
import raccoonDay from "./photos/raccoon-day.jpg";
import coffeeDay from "./photos/coffee-day.jpg";
import catDay from "./photos/cat-day.jpg";

const STAMP = "#ff9b2f";

function Bar({ time = "7:42", className = "text-fg" }) {
  return (
    <div className={`absolute inset-x-0 top-0 z-10 flex h-9 items-center justify-between px-5 text-[12px] font-semibold tabular ${className}`}>
      <span>{time}</span>
      <span className="absolute left-1/2 top-[11px] h-[13px] w-[13px] -translate-x-1/2 rounded-full bg-black" />
      <span className="flex items-center gap-1.5">
        <span className="flex items-end gap-[1.5px]">{[4, 6, 8, 10].map((h) => <i key={h} className="block w-[2.5px] rounded-[1px] bg-current" style={{ height: h }} />)}</span>
        <span className="relative ml-0.5 h-[10px] w-[20px] rounded-[3px] border border-current p-[1.5px] after:absolute after:-right-[3px] after:top-[2.5px] after:h-[3px] after:w-[1.5px] after:rounded-full after:bg-current"><i className="block h-full w-[80%] rounded-[1px] bg-current" /></span>
      </span>
    </div>
  );
}
const Face = ({ name, size = 30, from, to }) => (
  <span className="flex shrink-0 items-center justify-center rounded-full font-semibold text-white" style={{ width: size, height: size, fontSize: size * 0.42, background: `linear-gradient(135deg, ${from}, ${to})` }}>{name}</span>
);
const Icon = ({ as: As, size = 21, ...rest }) => <As size={size} strokeWidth={1.9} {...rest} />;
const Tabs = ({ on = "home" }) => (
  <div className="absolute inset-x-0 bottom-0 grid h-[60px] grid-cols-3 items-start border-t border-line bg-canvas pt-2.5 text-[11px]">
    {[["home", House, "Home"], ["messages", MessageCircle, "Messages"]].map(([id, As, label]) => (
      <span key={id} className={`flex flex-col items-center gap-0.5 ${id === on ? "text-fg" : "text-fg-subtle"}`}><As size={21} strokeWidth={id === on ? 2.3 : 1.8} fill={id === on && id === "home" ? "currentColor" : "none"} />{label}</span>
    ))}
    <span className="flex flex-col items-center gap-0.5 text-fg-subtle"><Face name="N" size={21} from="#7c3aed" to="#e879f9" />Account</span>
  </div>
);
const Head = ({ title }) => (
  <div className="flex h-11 items-center gap-3 px-3.5 text-fg">
    <Icon as={Menu} size={20} />
    {title ? <span className="flex-1 text-[16px] font-semibold">{title}</span>
      : <span className="flex flex-1 items-center gap-1.5"><LogoMark size={22} /><span className="font-display text-[18px] font-extrabold tracking-tight">Mesh</span></span>}
    <Icon as={Aperture} size={20} /><Icon as={Search} size={20} /><Icon as={Bell} size={20} />
  </div>
);
const Print = ({ src, date, className = "", at = "center" }) => (
  <span className={`relative block overflow-hidden bg-black ${className}`}>
    <img src={src} alt="" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: at }} />
    {date && <span className="absolute bottom-1.5 right-1.5"><SevenSeg text={date} height={8} color={STAMP} glow /></span>}
  </span>
);

function Lock() {
  return (
    <div className="absolute inset-0 text-white" style={{ background: "radial-gradient(130% 60% at 50% 108%, #ffc58a 0, #f47f6b 18%, #b0418f 40%, #4f2a8c 66%, #160b2e 100%)" }}>
      <Bar time="" className="text-white" />
      <p className="mt-[62px] text-center text-[14px] font-medium text-white/85">Thursday 18 February</p>
      <p className="text-center font-display text-[84px] font-semibold leading-[1.02] tracking-tight tabular">9:00</p>
      <div className="mx-3 mt-5 flex gap-2.5 rounded-[20px] bg-[#0d0716]/55 p-3">
        <LogoMark size={36} />
        <span className="min-w-0 flex-1 leading-snug">
          <span className="flex justify-between text-[13.5px] font-semibold">O-Week night 2 developed<span className="font-normal text-white/60">now</span></span>
          <span className="mt-0.5 block text-[13px] text-white/85">143 photos by 18 people. See what you missed.</span>
        </span>
      </div>
      <div className="relative mx-auto mt-7 h-[230px] w-[272px]">
        {[[catface, "-9deg", -2, 24], [coffee, "8deg", 142, 18], [racface, "-1deg", 66, 0]].map(([src, turn, x, y]) => (
          <span key={turn} className="absolute block w-[138px] rounded-[3px] bg-white p-[7px] pb-[22px] shadow-2xl" style={{ left: x, top: y, transform: `rotate(${turn})` }}>
            <Print src={src} date="17 02 '27" className="aspect-[3/4] w-full" />
          </span>
        ))}
      </div>
    </div>
  );
}

function RollCamera() {
  return (
    <div className="absolute inset-0 bg-[#0b0b0d] text-white">
      <Bar time="11:47" className="text-white" />
      <div className="mt-9 flex h-12 items-center px-3">
        <X size={20} />
        <span className="flex-1 text-center leading-tight"><b className="block text-[14px] font-semibold">O-Week night 2</b><span className="text-[12px] text-white/60">Develops tomorrow at 9:00</span></span>
        <Volume2 size={18} /><Zap size={18} className="ml-3 text-[#ffd34d]" fill="currentColor" />
      </div>
      <div className="relative mt-1.5 aspect-[3/4] w-full overflow-hidden bg-black font-mono text-[12px] font-semibold [text-shadow:0_1px_2px_rgba(0,0,0,.7)]">
        <img src={racface} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <span className="absolute left-3 top-3 rounded-[3px] border border-white/80 px-1 text-[10px] leading-4">AUTO</span>
        <span className="absolute right-3 top-3 text-[11px]">4:3</span>
        <span className="absolute left-1/2 top-[42%] h-[74px] w-[92px] -translate-x-1/2 -translate-y-1/2">
          {["left-0 top-0 border-l-2 border-t-2", "right-0 top-0 border-r-2 border-t-2", "bottom-0 left-0 border-b-2 border-l-2", "bottom-0 right-0 border-b-2 border-r-2"].map((c) => <i key={c} className={`absolute h-3.5 w-3.5 border-white/90 ${c}`} />)}
        </span>
        <span className="absolute left-1/2 top-[66%] flex -translate-x-1/2 items-center gap-1 rounded-[3px] bg-black/50 px-2 py-0.5 text-[12px]"><Check size={13} strokeWidth={3} className="text-[#4ade80]" />TAKEN</span>
        <span className="absolute bottom-2.5 left-3 flex items-baseline gap-1.5"><b className="text-[26px] leading-none">26</b><span className="text-[11px] text-white/85">left</span></span>
        <span className="absolute bottom-3 right-3"><SevenSeg text="17 02 '27" height={13} color={STAMP} glow /></span>
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center px-4 pt-6">
        <span className="flex h-9 w-[82px] items-center rounded-full bg-white/15 font-mono text-[14px] font-bold"><b className="flex-1 text-center">W</b><i className="h-5 w-px bg-white/30" /><b className="flex-1 text-center">T</b></span>
        <span className="relative h-[68px] w-[68px] rounded-full border-[5px] border-white"><i className="absolute inset-[4px] rounded-full bg-white" /></span>
        <span className="flex h-11 w-11 items-center justify-center justify-self-end rounded-full bg-white/15"><SwitchCamera size={20} /></span>
      </div>
    </div>
  );
}

function RollDeveloped() {
  const shots = [[racface, "50% 40%"], [catface], [grass], [coffee], [brick], [cateye, "40% 40%"], [racwide, "20% 50%"], [gravel]];
  return (
    <div className="absolute inset-0 bg-canvas text-fg">
      <Bar time="9:01" />
      <div className="mt-9 flex h-10 items-center px-3.5"><ArrowLeft size={20} /><span className="flex-1" /><Ellipsis size={20} /></div>
      <p className="text-center text-[12px] font-semibold text-[#ff9b2f]">Developed Thursday 18 February</p>
      <p className="mt-0.5 text-center font-display text-[23px] font-bold tracking-tight">O-Week night 2</p>
      <p className="mt-0.5 text-center text-[13px] text-fg-muted">143 photos by 18 people</p>
      <div className="mt-3 flex gap-1.5 whitespace-nowrap pl-3.5 text-[12px] font-semibold">
        <span className="rounded-full bg-fg px-3 py-1.5 text-canvas">Everyone 143</span><span className="rounded-full bg-surface-2 px-3 py-1.5 text-fg-muted">@tommo 27</span><span className="rounded-full bg-surface-2 px-3 py-1.5 text-fg-muted">@priya 24</span>
      </div>
      <div className="mt-3.5 grid grid-cols-2 gap-[5px] px-[5px]">
        {shots.map(([src, at], i) => <Print key={i} src={src} at={at} date="17 02 '27" className="aspect-[3/4] w-full" />)}
      </div>
    </div>
  );
}

const Act = ({ as: As, n, on, className = "" }) => <span className={`flex items-center gap-1 text-[13px] font-semibold ${className}`}><As size={22} strokeWidth={1.9} fill={on ? "currentColor" : "none"} />{n}</span>;
function Home() {
  return (
    <div className="absolute inset-0 bg-canvas text-fg">
      <Bar />
      <div className="pt-9"><Head /></div>
      <div className="flex items-center gap-2.5 px-3.5 pt-1.5">
        <Face name="P" size={34} from="#f59e0b" to="#e11d48" />
        <span className="flex-1 leading-tight"><b className="text-[14px] font-semibold">priya</b> <span className="text-[13px] text-fg-subtle">2h</span><span className="flex items-center gap-1 text-[12px] text-fg-muted"><MapPin size={11} />West End, Brisbane</span></span>
        <Ellipsis size={19} />
      </div>
      <img src={coffeeDay} alt="" className="mt-2.5 h-[236px] w-full object-cover" />
      <div className="mt-2.5 flex items-center gap-4 px-3.5"><Act as={Heart} n="12" on className="text-like" /><Act as={MessageCircle} n="3" /><Act as={Repeat2} /><Act as={Send} /><span className="flex-1" /><Act as={Bookmark} /></div>
      <p className="mt-2 px-3.5 text-[13.5px] leading-[1.4]"><b className="font-semibold">priya</b> first one of exam week. send help, or a second one</p>
      <div className="mx-3.5 mt-3.5 flex items-center gap-3 rounded-card border border-line bg-surface p-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-2 text-success-text"><CheckCheck size={20} /></span>
        <span className="leading-snug"><b className="block text-[14px] font-semibold">You're all caught up</b><span className="text-[12.5px] text-fg-subtle">That's everything new.</span></span>
      </div>
      <Tabs />
    </div>
  );
}

function Flicks() {
  return (
    <div className="absolute inset-0 bg-black text-white">
      <img src={raccoonDay} alt="" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: "42% 50%" }} />
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/5 to-black/45" />
      <Bar className="text-white" />
      <div className="absolute inset-x-0 top-9 flex h-11 items-center px-3.5"><ArrowLeft size={21} /><b className="flex-1 pl-3 text-[16px] font-semibold">Flicks</b><Volume2 size={19} /></div>
      <div className="absolute bottom-[216px] right-3 flex flex-col items-center gap-4 text-[12px] font-semibold">
        {[[Heart, "2.1K"], [MessageCircle, "88"], [Repeat2, "340"], [Bookmark, "612"]].map(([As, n]) => <span key={n} className="flex flex-col items-center gap-0.5"><As size={26} strokeWidth={1.9} />{n}</span>)}
        <span className="rounded-full bg-white/25 p-1"><Ellipsis size={22} /></span>
      </div>
      <div className="absolute inset-x-3.5 bottom-[172px] pr-14 text-[13.5px] leading-snug"><b className="font-semibold">@binchickenrivals</b><span className="block text-white/85">same bin, same time, every night</span></div>
      <div className="absolute inset-x-2.5 bottom-3 rounded-[20px] bg-surface p-4 text-fg">
        <p className="flex items-center gap-2 text-[15px] font-semibold"><Info size={17} className="text-accent-text" />Why you're seeing this</p>
        <p className="mt-2.5 text-[13px] leading-snug text-fg">People have been saving and sharing it.</p>
        <p className="mt-1.5 text-[13px] leading-snug text-fg">It's about animals, one of your topics.</p>
        <p className="mt-3 text-[12.5px] leading-snug text-fg-subtle">How long you watch never counts.</p>
      </div>
    </div>
  );
}

const Tick = () => <svg width="14" height="14" viewBox="0 0 24 24" className="inline-block align-[-2px]"><path fill="#a78bfa" d="m12 1.8 2.6 2 3.2-.3 1 3.1 2.8 1.7-.9 3.1.9 3.2-2.8 1.7-1 3-3.2-.2-2.6 2-2.6-2-3.2.3-1-3.1-2.8-1.7.9-3.2-.9-3.1 2.8-1.7 1-3.1 3.2.3z" /><path d="m8 12 2.8 2.7L16 9.4" fill="none" stroke="#09090b" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
function News() {
  return (
    <div className="absolute inset-0 bg-canvas text-fg">
      <Bar />
      <div className="pt-9"><Head title="News" /></div>
      <div className="px-4 pt-2">
        <p className="flex items-center gap-2 text-[12px]"><span className="rounded-full bg-accent-soft px-2 py-0.5 font-semibold text-accent-text">Explainer</span><span className="font-semibold text-accent-text">Local</span></p>
        <p className="mt-2 font-display text-[24px] font-bold leading-[1.16] tracking-tight">Night buses are back. Here's who gets one, and who still walks</p>
        <div className="mt-3.5 flex items-start gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#e7e5e4] font-display text-[15px] font-extrabold text-black">NR</span>
          <span className="text-[13px] leading-snug"><b className="font-semibold">Dana Whitlock</b> <Tick /><span className="block text-fg-muted">Northside Record, Brisbane</span></span>
        </div>
        <p className="mt-2.5"><span className="inline-flex items-center gap-1.5 rounded-full bg-warning-text/15 px-2.5 py-1 text-[12.5px] font-semibold text-warning-text"><Landmark size={13} />Political affiliation: The Ferry Party</span></p>
        <div className="mt-3 rounded-control border border-warning-text/30 bg-warning-text/10 p-3 text-[13px] leading-snug"><b className="font-semibold text-warning-text">Corrected at 6:10 pm.</b> <span className="text-fg">An earlier version said five routes. It's four.</span></div>
        <p className="mt-4 text-[14px] font-semibold">The 60-second version</p>
        {["Four routes run until 2am from Friday.", "Two suburbs asked for one and missed out."].map((t) => <p key={t} className="mt-1.5 flex gap-2 text-[13.5px] leading-snug text-fg-muted"><i className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />{t}</p>)}
        <p className="mt-4 text-[14px] font-semibold">4 sources</p>
        {["Council transport budget, page 41", "Interview, bus drivers' union"].map((t) => <p key={t} className="mt-1.5 flex items-center gap-2 rounded-control bg-surface px-3 py-2.5 text-[13px]"><ScrollText size={15} className="shrink-0 text-fg-subtle" /><span className="truncate">{t}</span></p>)}
      </div>
    </div>
  );
}

function Circles() {
  return (
    <div className="absolute inset-0 bg-canvas text-fg">
      <Bar className="text-white" />
      <span className="relative block h-[168px] overflow-hidden"><img src={catDay} alt="" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: "50% 38%" }} /><i className="absolute inset-0 bg-gradient-to-t from-canvas via-transparent to-black/40" /></span>
      <div className="relative -mt-9 px-4">
        <span className="flex h-[66px] w-[66px] items-center justify-center rounded-[18px] bg-[#0f766e] text-white ring-4 ring-canvas"><svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor"><path d="M4 4.2 8.2 7a10 10 0 0 1 7.6 0L20 4.2c.6-.4 1.2 0 1.2.7v7.6c0 4.6-4.1 7.7-9.2 7.7s-9.2-3.1-9.2-7.7V4.9c0-.7.6-1.1 1.2-.7Z" /><g fill="#0f766e"><circle cx="8.6" cy="12.4" r="1.25" /><circle cx="15.4" cy="12.4" r="1.25" /><path d="M10.8 15h2.4L12 16.4z" /></g></svg></span>
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <span className="min-w-0"><b className="block font-display text-[21px] font-bold leading-tight tracking-tight">Cats of Brisbane</b><span className="text-[13px] text-fg-muted"><b className="font-semibold text-[#2dd4bf]">2,418 members</b></span></span>
          <span className="flex shrink-0 items-center gap-1.5 rounded-control bg-[#0f766e] px-3.5 py-2.5 text-[13.5px] font-semibold text-white"><UserPlus size={16} />Join</span>
        </div>
        <div className="mt-4 rounded-card border border-line bg-surface p-3.5">
          <p className="flex items-center gap-2 text-[14px] font-semibold"><ScrollText size={16} className="text-[#2dd4bf]" />Rules</p>
          {["Cats only. Dogs on Sundays.", "No selling kittens.", "Be kind to new owners."].map((r) => <p key={r} className="mt-2 text-[13.5px] leading-snug text-fg-muted">{r}</p>)}
        </div>
        <div className="mt-2.5 flex items-center gap-3 rounded-card border border-line bg-surface p-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0f766e]/25 text-[#2dd4bf]"><CalendarDays size={18} /></span>
          <span className="min-w-0 flex-1 leading-snug"><b className="block truncate text-[14px] font-semibold">Shelter open day</b><span className="text-[12.5px] text-fg-subtle">Saturday at 10:00 am</span></span><ChevronRight size={17} className="text-fg-subtle" />
        </div>
        <div className="mt-4 flex items-center gap-2.5">
          <Face name="J" size={32} from="#0ea5e9" to="#6366f1" /><span className="text-[13.5px] leading-snug"><b className="font-semibold">jess.w</b> <span className="text-fg-subtle">14m</span><span className="block text-fg-muted">he's found the warm laptop again</span></span>
        </div>
      </div>
    </div>
  );
}

const Day = ({ m, d }) => <span className="flex h-[58px] w-[52px] shrink-0 flex-col items-center justify-center rounded-control bg-surface-2"><i className="text-[12px] font-semibold not-italic text-accent-text">{m}</i><b className="text-[21px] font-bold leading-none tabular">{d}</b></span>;
function Gatherings() {
  return (
    <div className="absolute inset-0 bg-canvas text-fg">
      <Bar />
      <div className="pt-9"><Head title="What's on" /></div>
      <div className="px-3.5 pt-1">
        <div className="rounded-card border border-line-strong bg-surface p-3.5">
          <div className="flex gap-3"><Day m="Feb" d="20" /><span className="min-w-0 leading-snug"><span className="text-[12.5px] font-semibold text-accent-text">Saturday at 5:30 am</span><b className="block text-[16px] font-semibold">Sunrise run, then coffee</b><span className="flex items-center gap-1 text-[12.5px] text-fg-muted"><MapPin size={12} />South Bank, Brisbane</span></span></div>
          <p className="mt-3 flex items-center gap-2 text-[13px] text-fg-muted"><span className="flex -space-x-2"><Face name="P" size={22} from="#f59e0b" to="#e11d48" /><Face name="T" size={22} from="#10b981" to="#0369a1" /><Face name="J" size={22} from="#0ea5e9" to="#6366f1" /></span><span className="whitespace-nowrap">priya, tommo, jess going</span></p>
          <div className="mt-3 grid grid-cols-2 gap-1.5 text-center text-[13.5px] font-semibold">
            <span className="flex items-center justify-center gap-1.5 rounded-control bg-accent py-2.5 text-white"><Check size={15} />Going</span>
            {["Interested", "Maybe", "Can't go"].map((t) => <span key={t} className="rounded-control border border-line-strong bg-surface-2 py-2.5">{t}</span>)}
          </div>
          <p className="mt-3 flex items-center gap-2 rounded-control bg-[#ff9b2f]/15 px-3 py-2.5 text-[13px] font-medium"><Aperture size={16} className="text-[#ff9b2f]" />This gathering has a roll</p>
        </div>
        {[["Feb", "21", "Sunday at 6:00 pm", "Long table dinner", "24 of 30 going"], ["Feb", "23", "Tuesday at 4:00 pm", "Exam cram, bring snacks", "9 going"]].map(([m, d, when, what, who]) => (
          <div key={d} className="mt-2.5 flex gap-3 rounded-card border border-line bg-surface p-3"><Day m={m} d={d} /><span className="min-w-0 leading-snug"><span className="text-[12.5px] font-semibold text-accent-text">{when}</span><b className="block truncate text-[15px] font-semibold">{what}</b><span className="mt-0.5 flex items-center gap-1 text-[12.5px] text-fg-muted"><Users size={12} />{who}</span></span></div>
        ))}
      </div>
    </div>
  );
}

const Bubble = ({ mine, children, className = "" }) => <span className={`block w-fit max-w-[78%] rounded-[19px] px-3.5 py-2 text-[14px] leading-snug ${mine ? "ml-auto rounded-br-md bg-accent text-white" : "rounded-bl-md bg-surface-3 text-fg"} ${className}`}>{children}</span>;
const WAVE = [22, 40, 66, 92, 58, 34, 70, 100, 82, 46, 28, 60, 88, 52, 30, 64, 42, 24, 50, 34];
function Messages() {
  return (
    <div className="absolute inset-0 bg-canvas text-fg">
      <Bar />
      <div className="mt-9 flex h-[54px] items-center gap-2.5 border-b border-line px-3">
        <ArrowLeft size={20} /><span className="flex -space-x-3"><Face name="T" size={30} from="#10b981" to="#0369a1" /><Face name="P" size={30} from="#f59e0b" to="#e11d48" /></span>
        <span className="min-w-0 flex-1 leading-tight"><b className="block truncate text-[14px] font-semibold">Thursday crew</b><span className="text-[12px] text-fg-subtle">6 people</span></span>
        <Phone size={19} /><Video size={21} className="ml-1" />
      </div>
      <div className="space-y-1.5 px-3 pt-4">
        <p className="pb-1 text-center text-[12px] font-semibold text-fg-muted">Today 9:04 am</p>
        <p className="pl-1 text-[12px] text-fg-subtle">tommo</p>
        <Bubble>roll's developed. WHO invited the raccoon</Bubble>
        <img src={racface} alt="" className="h-[132px] w-[116px] rounded-[19px] object-cover" />
        <Bubble mine className="!mt-3">that's gary. gary's family now</Bubble>
        <span className="!mt-3 flex w-[222px] items-center gap-2 rounded-[19px] rounded-bl-md bg-surface-3 px-2.5 py-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-white"><Play size={16} fill="currentColor" /></span>
          <span className="flex h-7 flex-1 items-center gap-[2px]">{WAVE.map((h, i) => <i key={i} className={`w-[3px] rounded-full ${i < 7 ? "bg-accent-text" : "bg-fg-subtle/60"}`} style={{ height: `${h}%` }} />)}</span><span className="text-[12px] tabular">0:14</span>
        </span>
        <Bubble mine className="!mt-3">same again tonight?</Bubble>
        <Bubble className="!mt-3">my place, 7</Bubble>
      </div>
      <div className="absolute inset-x-0 bottom-0 flex items-center gap-2 border-t border-line px-3 pb-4 pt-2.5"><Image size={21} className="text-fg-muted" /><span className="flex-1 rounded-full bg-surface-2 px-4 py-2.5 text-[14px] text-fg-subtle">Message</span><span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-white"><Mic size={19} /></span></div>
    </div>
  );
}

function Brick() {
  return (
    <div className="absolute inset-0 bg-canvas text-fg">
      <img src={brick} alt="" className="absolute inset-0 h-full w-full rotate-90 scale-[2.2] object-cover opacity-70" />
      <div className="absolute inset-0" style={{ background: "radial-gradient(90% 60% at 50% 42%, rgba(9,9,11,.80), rgba(9,9,11,.45) 70%, rgba(9,9,11,.75))" }} />
      <Bar time="8:48" />
      <div className="absolute inset-0 flex flex-col items-center justify-center px-6 pb-10 text-center">
        <span className="flex h-[70px] w-[70px] items-center justify-center rounded-full bg-[#7c3aed]/35 text-accent-text"><BrickWall size={33} /></span>
        <p className="mt-5 font-display text-[24px] font-bold leading-[1.15] tracking-tight">That's your 45 minutes of Home today</p>
        <p className="mt-2.5 text-[14.5px] leading-snug text-fg/80">Home opens again at midnight. Everything else is still open.</p>
        <p className="mt-4 rounded-full bg-black/60 px-4 py-2 text-[14px] font-semibold tabular">Opens in 3h 12m</p>
        <span className="mt-6 flex w-full items-center justify-center gap-2 rounded-control bg-accent py-3 text-[14.5px] font-semibold text-white"><MessageCircle size={17} />Open Messages</span>
      </div>
      <div className="absolute inset-x-3.5 bottom-5 grid grid-cols-3 rounded-card bg-black/65 py-3 text-center text-[12px] font-medium text-fg/85">
        {[[MessageCircle, "Messages"], [Phone, "Calls"], [Newspaper, "News"]].map(([As, t]) => <span key={t} className="flex flex-col items-center gap-1"><As size={18} />{t}</span>)}
      </div>
    </div>
  );
}

export const SCREENS = { lock: Lock, camera: RollCamera, developed: RollDeveloped, home: Home, flicks: Flicks, news: News, circles: Circles, gatherings: Gatherings, messages: Messages, brick: Brick };
