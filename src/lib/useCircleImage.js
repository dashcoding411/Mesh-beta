import { createElement, Fragment, lazy, Suspense, useRef, useState } from "react";
import { setCircleImage } from "./db";
import { validateMediaFile } from "./validate";
import { useToast } from "../components/ui/toast-context";
const PhotoCropper = lazy(() => import("../components/ui/PhotoCropper"));

const NAMES = { bannerUrl: "Banner", photoUrl: "Photo" };

/**
 * Changing a circle's banner or photo (its admin's job), from the circle page
 * or Manage. Render `{inputs}` and `{cropper}`; `choose(field)` opens the
 * picker for "bannerUrl" or "photoUrl". The square photo goes through the
 * cropper; a banner goes up as it is. `busy` is the field being saved.
 */
export function useCircleImage(group, onSaved) {
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const [cropping, setCropping] = useState(null);
  const banner = useRef(null);
  const photo = useRef(null);

  const save = async (field, file) => {
    if (file) {
      const v = validateMediaFile(file, "image");
      if (v.error) return toast({ tone: "error", title: v.error });
    }
    setBusy(field);
    try {
      await setCircleImage(group, field, file);
      await onSaved();
      toast({ title: `${NAMES[field]} ${file ? "updated" : "removed"}` });
    } catch (err) {
      toast({ tone: "error", title: "Couldn't save that", body: err?.name === "UnsafeImageError" || err?.message?.includes("quickly") ? err.message : "Check your connection and try again." });
    } finally {
      setBusy(null);
    }
  };

  const picked = (field) => (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (field === "photoUrl") setCropping(f);
    else save(field, f);
  };
  const input = (ref, field) => createElement("input", {
    key: field, ref, type: "file", accept: "image/*", className: "hidden", tabIndex: -1, "aria-hidden": true, onChange: picked(field),
  });

  return {
    busy,
    choose: (field) => (field === "photoUrl" ? photo : banner).current?.click(),
    remove: (field) => save(field, null),
    inputs: createElement(Fragment, null, input(banner, "bannerUrl"), input(photo, "photoUrl")),
    cropper: cropping
      ? createElement(Suspense, { fallback: null }, createElement(PhotoCropper, {
        file: cropping, shape: "square", title: "Adjust the circle photo",
        onCancel: () => setCropping(null),
        onDone: async (f) => { setCropping(null); await save("photoUrl", f); },
      }))
      : null,
  };
}
