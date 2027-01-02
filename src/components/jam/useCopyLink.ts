import { useEffect, useState } from "react";
import { jamLinkWith } from "@/lib/jam/guestServer";
import { useJamStore } from "@/store/jamStore";
import { useMessageStore } from "@/store/messageStore";

/** Copies the link to the Jam. `copied` is true for a moment after. */
export function useCopyLink() {
  const code = useJamStore((s) => s.code);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(jamLinkWith(code, useJamStore.getState().shared));
      setCopied(true);
    } catch {
      useMessageStore.getState().showError("The link couldn't be copied. Show the code and read it out instead.");
    }
  };
  return { copied, copy };
}
