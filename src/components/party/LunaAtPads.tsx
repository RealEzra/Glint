import { useEffect, useRef, useState } from "react";
import { LunaPeeking } from "@/components/party/Luna";
import { useMet } from "@/components/party/Met";
import { useMusicPulse } from "@/hooks/useMusicPulse";
import { usePartyStore } from "@/lib/party/partyStore";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** Nobody has touched the pads for this long. */
const QUIET_MS = 12_000;
/** Without being petted before, she only comes now and then. */
const CHANCE = 0.3;

export function LunaPaw({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 18 22" className={className}>
      <path className="luna-fur luna-edge" d="M3.4 5C3.4-1 14.4-1 14.4 5 15 9 16.2 12 16.1 15.5c0 3.6-3.1 5.5-7.3 5.5s-7.2-1.9-7.2-5.5C1.5 12 2.9 9 3.4 5Z" />
      <path className="luna-stripe luna-thin" d="M3 4.5q5.5 2 11.3 0M2.5 9q6 2.2 12.5 0" />
      <path className="luna-toes" d="M6 16.5v3.8M11.5 16.5v3.8" />
    </svg>
  );
}

/** Luna looks over the edge of the pads and taps one in time, until someone plays. Nobody hears it. */
export function LunaAtPads({ busy }: { busy: boolean }) {
  const surprises = useAppStore((s) => s.surprises);
  const friends = usePartyStore((s) => s.petted === "luna");
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const [lucky] = useState(() => Math.random() < CHANCE);
  const [here, setHere] = useState(false);
  const paw = useRef<HTMLDivElement | null>(null);
  const comes = surprises && (friends || lucky) && isPlaying && !busy;
  useMusicPulse(paw, here);
  useMet("luna", here);
  useEffect(() => {
    if (!comes) return;
    const timer = window.setTimeout(() => setHere(true), QUIET_MS);
    return () => {
      window.clearTimeout(timer);
      setHere(false);
    };
  }, [comes]);
  if (!surprises) return null;
  return (
    <div ref={paw} aria-hidden data-here={here || undefined} className="luna-pads">
      <div className="luna-pads-edge"><LunaPeeking /></div>
      <LunaPaw className="luna-pads-paw" />
    </div>
  );
}
