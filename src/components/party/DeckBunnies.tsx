import { useEffect, useRef, useState } from "react";
import { OneBunny } from "@/components/party/Bunnies";
import { useMet } from "@/components/party/Met";
import { useMusicPulse } from "@/hooks/useMusicPulse";
import type { DecksView, Side } from "@/lib/local/twoDecks";
import { type BunnyMood, bunnyMoods } from "@/lib/party/deckBunnies";
import { usePartyStore } from "@/lib/party/partyStore";
import { useSummon } from "@/lib/party/summon";
import { useAppStore } from "@/store/appStore";

/** They take their time to look for a seat. */
const ARRIVE_MS = 9000;
/** Without being petted before, they only come now and then. */
const CHANCE = 0.35;

/** Quinn and Chunky sometimes sit down on the two records, one on each. Null while they don't, or while there's a record missing. */
export function useDeckBunnies(view: DecksView | null): Record<Side, BunnyMood> | null {
  const surprises = useAppStore((s) => s.surprises);
  const friends = usePartyStore((s) => s.petted === "bunnies" || s.pets.includes("bunnies"));
  const [lucky] = useState(() => Math.random() < CHANCE);
  const [here, setHere] = useState(false);
  const ready = surprises && Boolean(view?.left.track && view.right.track);
  useSummon("deckmates", () => setHere((was) => !was));
  useEffect(() => {
    if (!ready || !(lucky || friends)) return;
    const timer = window.setTimeout(() => setHere(true), ARRIVE_MS);
    return () => window.clearTimeout(timer);
  }, [ready, lucky, friends]);
  const shown = ready && here;
  useMet("deckmates", shown);
  return shown && view ? bunnyMoods(view) : null;
}

export function DeckBunny({ side, mood, held }: { side: Side; mood: BunnyMood; held: boolean }) {
  const seat = useRef<HTMLDivElement>(null);
  // A nap has no beat
  useMusicPulse(seat, mood !== "dozes");
  const who = side === "left" ? "chunky" : "quinn";
  return (
    <div ref={seat} aria-hidden className="deck-bunny" data-who={who} data-mood={mood} data-held={held || undefined}>
      <span><OneBunny who={who} /></span>
    </div>
  );
}
