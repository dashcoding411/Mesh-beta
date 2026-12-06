import { useEffect } from "react";

// How far down each list page was (address -> scrollTop), for this visit.
const places = new Map();

/**
 * List pages keep their place: leaving one remembers how far down it was,
 * and coming back puts it there again, once the page is tall enough (its
 * content may still be arriving). `placeKey` is the page's address, or null
 * for pages that manage their own scrolling. (Home also keeps its own.)
 */
export function useScrollMemory(placeKey) {
  useEffect(() => {
    const main = document.getElementById("mesh-main");
    if (!placeKey || !main) return undefined;
    const save = (e) => {
      if (e.target instanceof Element && e.target.matches("[data-scroll]") && main.contains(e.target)) places.set(placeKey, e.target.scrollTop);
    };
    document.addEventListener("scroll", save, true);
    const want = places.get(placeKey) || 0;
    let frame = 0;
    let tries = 0;
    // Once the page is tall enough (content may still be arriving).
    const restore = () => {
      const el = main.querySelector("[data-scroll]");
      if (el && el.scrollHeight - el.clientHeight >= want) { el.scrollTop = want; return; }
      if (++tries < 45) frame = requestAnimationFrame(restore);
    };
    if (want) frame = requestAnimationFrame(restore);
    return () => { document.removeEventListener("scroll", save, true); cancelAnimationFrame(frame); };
  }, [placeKey]);
}
