import { useEffect } from "react";
import { Met } from "@/components/party/Met";
import { isSilence } from "@/lib/party/eggs";
import { Hall, type Stir } from "@/lib/party/hall";
import { applause, stirs } from "@/lib/party/noises";
import { usePartyStore } from "@/lib/party/partyStore";
import { makeNoise } from "@/lib/party/shelfTune";
import { usePlayerStore } from "@/store/playerStore";

/** Whoever moves hears the others in the hall, and whoever doesn't gets applause at the end. */
function sitIn(song: string): () => void {
  const player = usePlayerStore.getState;
  const { progressMs, track } = player();
  const hall = new Hall(performance.now(), progressMs);
  const heard = (stir: Stir | null) => void (stir && makeNoise(stirs(stir)));
  const stir = () => heard(hall.stir(performance.now()));
  const move = (e: PointerEvent) => heard(hall.move(Math.hypot(e.movementX, e.movementY), performance.now()));
  // Whoever leaves the room isn't heard, but doesn't sit still either
  const leave = () => void (document.hidden && hall.stir(performance.now()));
  const others = ["pointerdown", "keydown", "wheel"] as const;
  window.addEventListener("pointermove", move, { passive: true });
  for (const name of others) window.addEventListener(name, stir, { capture: true, passive: true });
  document.addEventListener("visibilitychange", leave);
  const unsubscribe = usePlayerStore.subscribe((s, before) => void (s.volumePercent !== before.volumePercent && stir()));
  return () => {
    window.removeEventListener("pointermove", move);
    for (const name of others) window.removeEventListener(name, stir, { capture: true });
    document.removeEventListener("visibilitychange", leave);
    unsubscribe();
    if (!hall.applauds(performance.now(), track?.durationMs ?? 0, player().speed)) return;
    makeNoise(applause);
    if (player().track?.id === song) usePartyStore.getState().setNote({ song, text: "You could have heard a pin drop" });
  };
}

/** While John Cage's 4′33″ plays, the visualizer, the glow and the pets hold still. */
export function Hush() {
  const silent = usePlayerStore((s) => s.isPlaying && isSilence(s.track?.title, s.track?.artist));
  const song = usePlayerStore((s) => s.track?.id);
  useEffect(() => {
    usePartyStore.getState().setHush(silent);
    if (silent && song) usePartyStore.getState().setNote({ song, text: "Listen to the room" });
    return () => usePartyStore.getState().setHush(false);
  }, [silent, song]);
  useEffect(() => (silent && song ? sitIn(song) : undefined), [silent, song]);
  return silent ? <Met id="silence" /> : null;
}
