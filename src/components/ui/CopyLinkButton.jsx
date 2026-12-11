import { Copy } from "lucide-react";
import { siteOrigin } from "@/lib/native";
import Button from "./Button";
import { useToast } from "./toast-context";

/** Copies a link to the page it's on. */
export default function CopyLinkButton({ children = "Copy link", ...rest }) {
  const toast = useToast();
  const copy = async () => {
    const { pathname, search } = window.location;
    try {
      await navigator.clipboard.writeText(siteOrigin() + pathname + search);
      toast({ title: "Link copied" });
    } catch {
      toast({ tone: "error", title: "Couldn't copy", body: "Copy it from the address bar instead." });
    }
  };
  return <Button icon={Copy} onClick={copy} {...rest}>{children}</Button>;
}
