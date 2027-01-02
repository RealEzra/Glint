import { type CSSProperties, useEffect, useState } from "react";
import { LunaPaw } from "@/components/party/LunaAtPads";
import { useMet } from "@/components/party/Met";
import { useHoldsStill } from "@/lib/motion";
import { usePartyStore } from "@/lib/party/partyStore";
import { useAppStore } from "@/store/appStore";

/** Nobody has touched the slider for this long. */
const QUIET_MS = 60_000;
/** As long as their animations in party.css. */
const STAYS_MS = { nudges: 3200, holds: 1900 };

/** Once petted, Luna nudges the slider between two records that play. It slides back, so nobody hears it. Move it meanwhile, and she holds on. */
export function LunaAtFader({ value, mixing }: { value: number; mixing: boolean }) {
  const friends = useAppStore((s) => s.surprises) && usePartyStore((s) => s.petted === "luna");
  const still = useHoldsStill();
  const [mood, setMood] = useState<"away" | "nudges" | "holds">("away");
  const comes = friends && mixing && !still;
  useEffect(() => {
    if (!comes) return;
    const timer = window.setTimeout(() => setMood("nudges"), QUIET_MS);
    return () => {
      window.clearTimeout(timer);
      setMood((mood) => (mood === "nudges" ? "holds" : mood));
    };
  }, [comes, value]);
  useEffect(() => {
    if (mood === "away") return;
    const timer = window.setTimeout(() => setMood("away"), STAYS_MS[mood]);
    return () => window.clearTimeout(timer);
  }, [mood]);
  useMet("luna", mood !== "away");
  if (mood === "away") return null;
  // She pushes it towards the middle, where there's room
  return (
    <span aria-hidden className="luna-fader" data-mood={mood} data-to={value < 0.5 ? "right" : "left"} style={{ "--at": value } as CSSProperties}>
      <span className="luna-fader-arm">
        <LunaPaw />
        <svg viewBox="0 -22 18 44">
          <path className="luna-fur" d="M3.4 5.5 2.2-23H15.6L14.4 5.5Z" />
          <path className="luna-line luna-fader-edge" d="M3.4 5.5 2.2-23M14.4 5.5 15.6-23" />
          <path className="luna-stripe luna-thin" d="M3.2 4.5q5.5 2 11.3 0M3-2q6 2.2 12 0M2.8-9q6 2.2 12.4 0M2.6-16q6 2.2 12.7 0" />
        </svg>
      </span>
    </span>
  );
}
