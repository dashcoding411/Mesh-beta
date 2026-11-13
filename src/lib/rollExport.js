// Roll photos leaving Mesh: saved to the device or handed to the share
// sheet, one or many at a time (components/rolls/RollSelect.jsx).

/** "Sam's 21st!" as part of a file name: "sams-21st". */
export function slug(title) {
  const s = String(title || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  return s || "roll";
}

/** A file name for photo `n` of `total` (counting from 1): "sams-21st-03.jpg". */
export function exportName(title, n, total) {
  const digits = Math.max(2, String(total).length);
  return `${slug(title)}-${String(n).padStart(digits, "0")}.jpg`;
}

/** `list` in runs of at most `size`, in order. */
export function inParts(list, size) {
  const parts = [];
  for (let i = 0; i < list.length; i += size) parts.push(list.slice(i, i + size));
  return parts;
}

/**
 * How photos leave on this device. An iPhone only puts photos in its Photos
 * app through the share sheet ("Save Images"), and a download there goes to
 * Files instead, so saving and sharing are one button. Everywhere else,
 * saving is a download, and sharing is offered where there's a share sheet
 * that takes files.
 */
export function exportWays({ ios, canShare }) {
  return { save: ios && canShare ? "sheet" : "download", share: !!canShare };
}

/** Whether this browser has a share sheet that takes photos. */
export function canShareFiles() {
  try { return !!navigator.canShare?.({ files: [new File([""], "photo.jpg", { type: "image/jpeg" })] }); }
  catch { return false; }
}

/** Saves one file to the device's downloads. */
export function downloadFile(file) {
  const href = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = href;
  a.download = file.name;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30000);
}

/**
 * Opens the share sheet with these files. Resolves to "shared", "dismissed"
 * (closed without choosing anything), or "blocked": browsers only open the
 * sheet soon after a tap, and fetching the photos used that time up, so it
 * has to be asked for again from a fresh tap.
 */
export async function shareFiles(files) {
  try {
    // Files only: with a title or text as well, an iPhone offers fewer places to send photos.
    await navigator.share({ files });
    return "shared";
  } catch (err) {
    if (err?.name === "AbortError") return "dismissed";
    if (err?.name === "NotAllowedError") return "blocked";
    throw err;
  }
}
