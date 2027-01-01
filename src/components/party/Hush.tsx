import { useEffect } from "react";
import { Met } from "@/components/party/Met";
import { isSilence } from "@/lib/party/eggs";
import { usePartyStore } from "@/lib/party/partyStore";
import { usePlayerStore } from "@/store/playerStore";

/** While John Cage's 4′33″ plays, the visualizer, the glow and the pets hold still. */
export function Hush() {
  const silent = usePlayerStore((s) => s.isPlaying && isSilence(s.track?.title, s.track?.artist));
  const song = usePlayerStore((s) => s.track?.id);
  useEffect(() => {
    usePartyStore.getState().setHush(silent);
    if (silent && song) usePartyStore.getState().setNote({ song, text: "Listen to the room" });
    return () => usePartyStore.getState().setHush(false);
  }, [silent, song]);
  return silent ? <Met id="silence" /> : null;
}
