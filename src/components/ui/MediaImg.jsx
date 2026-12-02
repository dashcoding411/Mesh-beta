import { useState } from "react";
import { ImageOff } from "lucide-react";
import { useMediaSrc } from "../../lib/media";

// Pictures already shown this visit, which appear at once when a page comes
// back instead of shimmering again.
const shown = new Set();

// <img> that resolves mesh-media: URLs, with loading and error states. A
// photo still downloading shimmers, so a slow one looks on its way, not broken.
export default function MediaImg({ src, alt, className = "", placeholderClass = "", onLoad, ...rest }) {
  const url = useMediaSrc(src);
  const [failedFor, setFailedFor] = useState(null);
  const [loadedFor, setLoadedFor] = useState(null);
  const loaded = loadedFor === url || shown.has(url);
  if (!src) return null;
  if (failedFor === url && url) {
    return (
      <span role="img" aria-label={alt || "Image unavailable"}
        className={`flex items-center justify-center gap-2 bg-surface-2 text-caption text-fg-subtle ${placeholderClass || className}`}>
        <ImageOff size={16} aria-hidden="true" /> Image unavailable
      </span>
    );
  }
  if (!url) return <span aria-hidden="true" className={`skeleton block ${placeholderClass || className}`} />;
  return (
    <img src={url} alt={alt} className={loaded ? className : `${className} skeleton`} decoding="async"
      onLoad={(e) => {
        if (shown.size > 3000) shown.clear();
        shown.add(url);
        setLoadedFor(url);
        onLoad?.(e);
      }} onError={() => setFailedFor(url)} {...rest} />
  );
}
