import { useEffect, useRef, useState } from "react";
import { ImageOff } from "lucide-react";
import { useMediaSrc } from "@/lib/media";

// Pictures already shown this visit, which appear at once when a page comes
// back instead of shimmering again.
const shown = new Set();

// One that doesn't arrive (a phone between wifi and mobile data, say) is
// asked for again after each of these, before Mesh gives up on it.
const RETRY_MS = [1500, 5000];

/**
 * <img> that resolves mesh-media: URLs, with loading and error states. A
 * photo still downloading shimmers, so a slow one looks on its way, not
 * broken; or shows `preview`, a small copy of it. `onFail` is called if it
 * can't be shown.
 */
export default function MediaImg({ src, alt, className = "", placeholderClass = "", preview, onLoad, onFail, style, ...rest }) {
  const url = useMediaSrc(src);
  const [missed, setMissed] = useState({ url: null, times: 0 });
  const [loadedFor, setLoadedFor] = useState(null);
  const retry = useRef(0);
  useEffect(() => () => clearTimeout(retry.current), []);
  const times = missed.url === url ? missed.times : 0;
  const loaded = loadedFor === url || shown.has(url);
  if (!src) return null;
  if (url && times > RETRY_MS.length) {
    return (
      <span role="img" aria-label={alt || "Image unavailable"}
        className={`flex items-center justify-center gap-2 bg-surface-2 text-caption text-fg-subtle ${placeholderClass || className}`}>
        <ImageOff size={16} aria-hidden="true" /> Image unavailable
      </span>
    );
  }
  if (!url) return <span aria-hidden="true" className={`skeleton block ${placeholderClass || className}`} />;
  return (
    <img key={times} src={url} alt={alt} className={loaded || preview ? className : `${className} skeleton`} decoding="async"
      style={loaded || !preview ? style : { ...style, background: `center / contain no-repeat url("${preview}")` }}
      onLoad={(e) => {
        if (shown.size > 3000) shown.clear();
        shown.add(url);
        setLoadedFor(url);
        onLoad?.(e);
      }}
      onError={() => {
        const miss = () => setMissed({ url, times: times + 1 });
        clearTimeout(retry.current);
        if (times < RETRY_MS.length) retry.current = setTimeout(miss, RETRY_MS[times]);
        else { miss(); onFail?.(); }
      }} {...rest} />
  );
}
