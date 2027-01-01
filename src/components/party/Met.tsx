import { useEffect } from "react";
import { usePartyStore } from "@/lib/party/partyStore";
import type { Surprise } from "@/lib/party/shelf";

/** Puts a surprise on the shelf in Settings while `shown` is true, but only once somebody can see it. */
export function useMet(id: Surprise, shown = true) {
  const known = usePartyStore((s) => s.found.includes(id));
  useEffect(() => {
    if (known || !shown) return;
    const look = () => {
      if (!document.hidden) usePartyStore.getState().meet(id);
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [id, known, shown]);
}

/** The same beside something that's only on the page while it shows. */
export function Met({ id }: { id: Surprise }) {
  useMet(id);
  return null;
}
