import { useEffect, useRef } from "react";
import { useMet } from "@/components/party/Met";
import { jamPair, NO_PAIR, sharesEarphones, watchPair } from "@/lib/party/earphones";
import { usePartyStore } from "@/lib/party/partyStore";
import { useSummon } from "@/lib/party/summon";
import { useAppStore } from "@/store/appStore";
import { useJamStore } from "@/store/jamStore";

const LOOK_MS = 5000;

/** In a Jam for two, Quinn and Chunky share a pair of earphones on both player bars, until someone leaves. PlayerPets shows them. */
export function Earphones() {
  const pair = useJamStore((s) => (s.phase === "on" || s.phase === "reconnecting" ? jamPair(s.members) : null));
  const sharing = usePartyStore((s) => s.sharing);
  const covered = useAppStore((s) => s.ambientOpen);
  const here = usePartyStore((s) => s.pets.includes("bunnies"));
  const watch = useRef(NO_PAIR);
  useMet("earphones", sharing && here && !covered);

  const share = () => {
    const { pets, callPets } = usePartyStore.getState();
    callPets(pets.includes("luna") ? "everyone" : "bunnies");
    usePartyStore.setState({ sharing: true });
  };
  useSummon("earphones", share);
  useEffect(() => {
    if (!pair) return;
    // Once for each pair, so whoever sends them away isn't asked again
    let asked = false;
    const look = () => {
      const { members, now } = useJamStore.getState();
      watch.current = watchPair(watch.current, pair, now?.playing === true && members.every((m) => m.here), Date.now());
      if (asked || !sharesEarphones(watch.current)) return;
      asked = true;
      share();
    };
    look();
    const timer = window.setInterval(look, LOOK_MS);
    return () => {
      window.clearInterval(timer);
      watch.current = NO_PAIR;
      usePartyStore.setState({ sharing: false });
    };
  }, [pair]);
  return null;
}
