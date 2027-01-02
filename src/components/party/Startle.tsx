import { useEffect } from "react";
import { useMet } from "@/components/party/Met";
import { subscribePulse } from "@/lib/audio/pulse";
import { usePartyStore } from "@/lib/party/partyStore";
import { FREEZE_MS, LoudWatch, NO_BEAT_MS, THUMP_MS } from "@/lib/party/startle";
import { useSummon } from "@/lib/party/summon";
import { usePlayerStore } from "@/store/playerStore";

const watch = new LoudWatch();
const freeze = () => usePartyStore.setState({ startled: "frozen" });

/** Quiet music that's suddenly very loud startles the bunnies. They freeze, and one thumps its foot with the next beat, as rabbits do. */
export function Startle() {
  const startled = usePartyStore((s) => s.startled);
  const bunnies = usePartyStore((s) => s.pets.includes("bunnies"));
  useMet("ears", startled !== null && bunnies);
  useSummon("ears", freeze);
  useEffect(() => {
    watch.add(usePlayerStore.getState().volumePercent, performance.now());
    return usePlayerStore.subscribe((now, before) => {
      if (now.volumePercent !== before.volumePercent && watch.add(now.volumePercent, performance.now()) && now.isPlaying) freeze();
    });
  }, []);
  useEffect(() => () => usePartyStore.setState({ startled: null }), []);
  useEffect(() => {
    if (startled === "frozen") {
      const since = performance.now();
      const thump = () => usePartyStore.setState({ startled: "thump" });
      const timer = window.setTimeout(thump, NO_BEAT_MS);
      let last = 1;
      const off = subscribePulse(({ beat }) => {
        if (beat > 0.6 && beat > last && performance.now() - since > FREEZE_MS) thump();
        last = beat;
      });
      return () => {
        off();
        window.clearTimeout(timer);
      };
    }
    if (startled !== "thump") return;
    const timer = window.setTimeout(() => usePartyStore.setState({ startled: null }), THUMP_MS);
    return () => window.clearTimeout(timer);
  }, [startled]);
  return null;
}
