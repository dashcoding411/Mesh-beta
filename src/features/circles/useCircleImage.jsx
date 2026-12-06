import { lazy, Suspense, useRef, useState } from "react";
import { setCircleImage } from "@/data";
import { validateMediaFile } from "@/lib/validate";
import { useToast } from "@/components/ui/toast-context";
const CircleCropper = lazy(() => import("./CircleCropper"));

const NAMES = { bannerUrl: "Banner", photoUrl: "Photo" };

/**
 * Changing a circle's banner or photo (its admin's job), from the circle page
 * or Manage. Render `{inputs}` and `{cropper}`; `choose(field)` opens the
 * picker for "bannerUrl" or "photoUrl". Either one is cropped and zoomed,
 * with a preview of the circle's page, before it's saved. `busy` is the
 * field being saved.
 */
export function useCircleImage(group, onSaved) {
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const [cropping, setCropping] = useState(null); // { field, file }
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
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast({ tone: "error", title: "Please choose an image file." });
    setCropping({ field, file });
  };
  const input = (ref, field) => (
    <input key={field} ref={ref} type="file" accept="image/*" className="hidden" tabIndex={-1} aria-hidden="true" onChange={picked(field)} />
  );

  return {
    busy,
    choose: (field) => (field === "photoUrl" ? photo : banner).current?.click(),
    remove: (field) => save(field, null),
    inputs: <>{input(banner, "bannerUrl")}{input(photo, "photoUrl")}</>,
    cropper: cropping ? (
      <Suspense fallback={null}>
        <CircleCropper group={group} field={cropping.field} file={cropping.file}
          onCancel={() => setCropping(null)}
          onDone={async (file) => { setCropping(null); await save(cropping.field, file); }} />
      </Suspense>
    ) : null,
  };
}
