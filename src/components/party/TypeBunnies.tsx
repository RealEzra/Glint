import { useEffect, useState } from "react";
import { BunniesSitting } from "@/components/party/Bunnies";
import { useMet } from "@/components/party/Met";
import { useSummon } from "@/lib/party/summon";
import { useAppStore } from "@/store/appStore";

/** Lines in a row without a single wrong key. */
const CLEAN_LINES = 20;
/** They look at whoever made the mistake, and then they go. */
const LOOK_MS = 1000;
const LEAVE_MS = 700;

/** Quinn and Chunky hop along the line with each key, for as long as nothing goes wrong. `part` is how far the line is typed. */
export function TypeBunnies({ clean, hits, part }: { clean: number; hits: number; part: number }) {
  const on = useAppStore((s) => s.surprises);
  const [summoned, setSummoned] = useState(false);
  useSummon("typing", () => setSummoned((was) => !was));
  const here = on && (summoned || clean >= CLEAN_LINES);
  const [phase, setPhase] = useState<"away" | "hops" | "looks" | "leaves">("away");
  /** Where they were when it happened. The line goes on without them. */
  const [stopped, setStopped] = useState(0);
  useMet("typing", here);
  useEffect(() => {
    if (here) return setPhase("hops");
    setPhase((was) => (was === "hops" ? "looks" : was));
    setStopped(part);
    // Only when they come or go
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [here]);
  useEffect(() => {
    if (phase !== "looks" && phase !== "leaves") return;
    const timer = window.setTimeout(() => setPhase(phase === "looks" ? "leaves" : "away"), phase === "looks" ? LOOK_MS : LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);
  const at = phase === "hops" ? part : stopped;
  return (
    <div aria-hidden className="type-bunnies" data-phase={on ? phase : "away"}>
      {on && phase !== "away" && <span style={{ left: `calc(${at} * (100% - 4.5rem))` }}><span data-hop={phase === "hops" ? hits % 2 : undefined}><BunniesSitting /></span></span>}
    </div>
  );
}
