import { useEffect, useRef, useState } from "react";
import { BunniesLying, BunniesSitting } from "../../src/components/party/Bunnies";
import { LunaSitting, LunaSleeping } from "../../src/components/party/Luna";
import { type Nap, Naps, type NapSong } from "./naps";

/** How long they look at whoever woke them. */
const AWAKE_MS = 5000;

const PICTURES = { luna: [LunaSleeping, LunaSitting], bunnies: [BunniesLying, BunniesSitting] } as const;

/** Luna, or Quinn and Chunky, asleep on the cover after a long time without a touch. They look up at the first one. */
export function CarPets({ song }: { song: NapSong | null }) {
  const naps = useRef<Naps | null>(null);
  const [pet, setPet] = useState<{ who: Nap; awake: boolean } | null>(null);
  const { id, album, shuffled, durationMs } = song ?? { id: "", album: "", shuffled: false, durationMs: 0 };

  useEffect(() => {
    naps.current = naps.current ?? new Naps();
    const who = naps.current.song(id ? { id, album, shuffled, durationMs } : null, Date.now());
    if (who) setPet((old) => (old?.who === who && !old.awake ? old : { who, awake: false }));
  }, [id, album, shuffled, durationMs]);

  useEffect(() => {
    const onTouch = () => {
      naps.current?.touched();
      setPet((old) => (old && !old.awake ? { who: old.who, awake: true } : old));
    };
    // Only listens: the volume and everything else still do what they always do
    const options = { capture: true, passive: true };
    const events = ["wheel", "keydown", "pointerdown", "touchstart"];
    for (const event of events) window.addEventListener(event, onTouch, options);
    return () => {
      for (const event of events) window.removeEventListener(event, onTouch, options);
    };
  }, []);

  const awake = pet?.awake;
  useEffect(() => {
    if (!awake) return;
    const timer = window.setTimeout(() => setPet(null), AWAKE_MS);
    return () => window.clearTimeout(timer);
  }, [awake]);

  if (!pet) return null;
  const Picture = PICTURES[pet.who][pet.awake ? 1 : 0];
  return (
    <div className="dt-pet" data-who={pet.who} data-awake={pet.awake ? "true" : "false"} aria-hidden>
      <div key={pet.awake ? "awake" : "asleep"} className="dt-pet-picture">
        <Picture />
      </div>
    </div>
  );
}
