import { useEffect, useRef } from "react";
import type { Surprise } from "@/lib/party/shelf";

const heard = new Map<Surprise, Set<() => void>>();

/** Brings a surprise right away, without its luck or its wait. Only the dev tools do. False when it isn't on the page. */
export function summon(id: Surprise): boolean {
  const all = heard.get(id);
  all?.forEach((run) => run());
  return Boolean(all?.size);
}

/** For a surprise that can come when it's asked to. */
export function useSummon(id: Surprise, run: () => void) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    const all = heard.get(id) ?? new Set();
    const call = () => latest.current();
    heard.set(id, all.add(call));
    return () => void all.delete(call);
  }, [id]);
}
