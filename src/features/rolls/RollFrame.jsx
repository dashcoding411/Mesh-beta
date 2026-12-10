import { ArrowLeft } from "lucide-react";
import IconButton from "@/components/ui/IconButton";
import { goBack } from "@/lib/router";

/** A roll's page, with Back, the roll's name and `right` across the top. */
export default function RollFrame({ title = "Roll", right, children }) {
  return (
    <div data-scroll className="min-h-0 flex-1 overflow-y-auto">
      <header className="sticky top-0 z-nav flex h-14 items-center gap-2 border-b border-line bg-canvas/90 px-2 pt-safe backdrop-blur glass-solid">
        <IconButton icon={ArrowLeft} label="Back" onClick={() => goBack("/rolls")} />
        <p className="min-w-0 flex-1 truncate text-callout font-semibold">{title}</p>
        {right}
      </header>
      <div className="mx-auto max-w-2xl px-4 pb-16 pt-6 md:px-6">{children}</div>
    </div>
  );
}
