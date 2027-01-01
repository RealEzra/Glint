import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "@/lib/motion";
import { type Combo, ComboWatch } from "@/lib/party/surprises";
import { useJamStore } from "@/store/jamStore";

const STAYS_MS = 3200;

/** Says so when friends send the same reaction at the same time. Each device notices it by itself. */
export function JamCombo() {
  const reactions = useJamStore((s) => s.reactions);
  const people = useJamStore((s) => s.members.filter((m) => m.here).length);
  const still = useReducedMotion() || document.documentElement.dataset.motion === "minimal";
  const [combo, setCombo] = useState<Combo | null>(null);
  const watch = useRef(new ComboWatch());
  const seen = useRef(0);

  useEffect(() => {
    for (const { id, by, reaction } of reactions) {
      if (id <= seen.current) continue;
      seen.current = id;
      const found = watch.current.add(by, reaction, performance.now());
      if (found) setCombo(found);
    }
  }, [reactions]);

  useEffect(() => {
    if (!combo) return;
    const timer = window.setTimeout(() => setCombo(null), STAYS_MS);
    return () => window.clearTimeout(timer);
  }, [combo]);

  // The cover on the Jam's page feels it too
  const id = combo?.id;
  useEffect(() => {
    if (id === undefined || still) return;
    const ring = (size: number, strength: number) => `0 0 0 ${size}px color-mix(in oklab, var(--primary) ${strength}%, transparent)`;
    document.querySelector(".jam-now-cover")?.animate?.({ boxShadow: [ring(0, 75), ring(26, 0)], scale: ["1", "1.045", "1"] }, { duration: 850, easing: "ease-out" });
  }, [id, still]);

  if (!combo) return null;
  return (
    <p key={combo.id} role="status" className="jam-combo solid-panel pointer-events-none fixed z-[61] flex items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold shadow-xl">
      <span className="text-xl leading-none">{combo.reaction}</span>
      <b key={combo.people} className="text-primary">×{combo.people}</b>
      {combo.people >= people ? "Everyone felt that" : "at the same time"}
    </p>
  );
}
