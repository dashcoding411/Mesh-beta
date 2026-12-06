import PhotoCropper from "@/components/ui/PhotoCropper";
import { CircleAvatar, CircleBanner } from "./CircleImages";

// The top of a circle's page (CirclePage) as a phone and a computer show it.
// The banner fills the width at a set height, so each shows a different part
// of a wide picture: the previews show which.
const DEVICES = [
  { id: "phone", label: "On a phone", width: 375, banner: 160, pad: 16, shown: 150 },
  { id: "computer", label: "On a computer", width: 1180, banner: 224, pad: 24, shown: 300 },
];

/**
 * Crops and zooms a new banner (3:1) or photo (square) for a circle, with a
 * live preview of the circle's page wearing it, before anything is saved.
 * The banner is saved at the size circle banners are kept at.
 */
export default function CircleCropper({ group, field, file, onCancel, onDone }) {
  const banner = field === "bannerUrl";
  return (
    <PhotoCropper file={file} onCancel={onCancel} onDone={onDone}
      {...(banner
        ? { title: "Adjust the banner", aspect: 3, outWidth: 1440, shape: "rect" }
        : { title: "Adjust the circle photo", outWidth: 720, shape: "control" })}
      preview={(view) => (
        <div className="flex flex-wrap items-start gap-3">
          {DEVICES.map((d) => (
            <Preview key={d.id} device={d} group={group} banner={banner ? view : null} photo={banner ? null : view} />
          ))}
        </div>
      )} />
  );
}

// Drawn at the device's real size, then scaled down to `shown` pixels wide.
function Preview({ device: d, group, banner, photo }) {
  const k = d.shown / d.width;
  // The banner, the photo hanging below it, a gap, the name, room below.
  const height = d.banner + 40 + 12 + 30 + 14;
  return (
    <figure className="m-0">
      <div className="box-content overflow-hidden rounded-[10px] border border-line bg-canvas" style={{ width: d.shown, height: Math.round(height * k) }}>
        <div className="origin-top-left" style={{ width: d.width, height, transform: `scale(${k})` }}>
          <div className="relative overflow-hidden" style={{ height: d.banner }}>
            {banner ? banner(d.width, d.banner) : <CircleBanner group={group} className="h-full" />}
            <div className="absolute inset-0 bg-gradient-to-t from-canvas via-canvas/10 to-transparent" />
          </div>
          <div className="relative mx-auto -mt-12 max-w-3xl" style={{ paddingInline: d.pad }}>
            {photo
              ? <span className="block w-fit overflow-hidden rounded-control ring-4 ring-canvas">{photo(88, 88)}</span>
              : <CircleAvatar group={group} size={88} className="ring-4 ring-canvas" />}
            <p className="mt-3 truncate font-display text-title-1 text-fg">{group.name}</p>
          </div>
        </div>
      </div>
      <figcaption className="mt-1.5 text-caption text-fg-subtle">{d.label}</figcaption>
    </figure>
  );
}
