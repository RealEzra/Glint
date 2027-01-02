import { useEffect, useRef, useState } from "react";
import { LunaPaw } from "@/components/party/LunaAtPads";
import { useMet } from "@/components/party/Met";
import { atTheDoor, BITS, type Door } from "@/lib/party/knock";
import { usePartyStore } from "@/lib/party/partyStore";
import { useSummon } from "@/lib/party/summon";
import { Instrument } from "@/lib/studio/instrument";
import { useStudioStore } from "@/lib/studio/studioStore";
import { useAppStore } from "@/store/appStore";

/** The sound is planned this early, so it's on time. */
const PLAN_MS = 120;
const TAP_MS = 110;
const USUAL_BEAT_MS = 480;

/** Whoever knocks "shave and a haircut" on the drums or pads gets the "two bits" back. With Luna around, it's her paw. */
export function KnockAnswer({ door }: { door: Door }) {
  const surprises = useAppStore((s) => s.surprises);
  const luna = usePartyStore((s) => s.petted === "luna" || s.pets.includes("luna"));
  const [phase, setPhase] = useState<"away" | "here" | "taps">("away");
  const stop = useRef(() => {});
  useMet("knock", phase === "taps");

  const answer = (beat: number) => {
    stop.current();
    let blocks: Instrument | null = null;
    const later = (run: () => void, ms: number) => window.setTimeout(run, ms);
    const [first, second] = BITS.map((beats) => beats * beat);
    const timers = [
      later(() => setPhase("here"), beat),
      later(() => {
        blocks = new Instrument();
        blocks.setVolume(useStudioStore.getState().keysLevel);
        blocks.block(0, PLAN_MS / 1000);
        blocks.block(1, (PLAN_MS + beat) / 1000);
      }, first - PLAN_MS),
      ...[first, second].flatMap((at) => [later(() => setPhase("taps"), at - 30), later(() => setPhase("here"), at + TAP_MS)]),
      later(() => stop.current(), second + 700),
    ];
    stop.current = () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      blocks?.close();
      setPhase("away");
      stop.current = () => {};
    };
  };
  const latest = useRef(answer);
  latest.current = answer;
  useEffect(() => {
    if (!surprises) return;
    // Another tap before the answer means they finish it themselves
    const leave = atTheDoor(door, (beat) => (beat === null ? stop.current() : latest.current(beat)));
    return () => {
      leave();
      stop.current();
    };
  }, [surprises, door]);
  useSummon("knock", () => answer(USUAL_BEAT_MS));

  if (phase === "away") return null;
  return <span aria-hidden className="knock-answer" data-phase={phase}>{luna ? <LunaPaw /> : <Stick />}</span>;
}

function Stick() {
  return (
    <svg viewBox="0 0 18 40">
      <path d="M7.6 0h2.8l.9 30h-4.6z" fill="#c99a62" />
      <ellipse cx="9" cy="33" rx="4.6" ry="6" fill="#e2bd8a" stroke="#8d6337" strokeWidth="0.7" />
    </svg>
  );
}
