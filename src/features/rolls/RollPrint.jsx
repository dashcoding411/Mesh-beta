import { useState } from "react";
import MediaImg from "@/components/ui/MediaImg";

/** A roll photo at the size of a grid: its small copy, or the photo itself if it hasn't one (older photos don't). */
export default function RollPrint({ photo, className = "" }) {
  const [whole, setWhole] = useState(!photo.thumb);
  return (
    <MediaImg src={whole ? photo.url : photo.thumb} alt="" loading="lazy" onFail={() => setWhole(true)}
      className={`h-full w-full object-cover ${className}`} placeholderClass="h-full w-full" />
  );
}
