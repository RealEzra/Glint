import { useEffect, useState } from "react";
import { InBackdrop } from "@/components/party/InBackdrop";
import { Met } from "@/components/party/Met";
import { HIDDEN_AFTER_MS, justEnded, LULLABY, LULLABY_BEAT_MS } from "@/lib/party/eggs";
import { useSummon } from "@/lib/party/summon";
import { Instrument } from "@/lib/studio/instrument";
import { useExtrasStore } from "@/store/extrasStore";
import { usePlayerStore } from "@/store/playerStore";

/** Much quieter than the music was, since nobody expects it. */
const LOUDNESS = 0.35;

const listening = () => {
  const { track, isPlaying, progressMs, queue } = usePlayerStore.getState();
  return {
    song: track?.id ?? null, isPlaying, positionMs: progressMs, durationMs: track?.durationMs ?? 0, upcoming: queue.length,
    sleeps: useExtrasStore.getState().sleepEndOfTrack,
  };
};

/** When the Ambient player stays open after the last song, a music box plays a lullaby after a few minutes of silence. */
export function HiddenTrack({ open }: { open: boolean }) {
  const [phase, setPhase] = useState<"no" | "waiting" | "playing">("no");

  useEffect(() => {
    if (!open) return setPhase("no");
    let before = listening();
    return usePlayerStore.subscribe(() => {
      const now = listening();
      if (justEnded(before, now)) setPhase("waiting");
      else if (now.isPlaying || now.song !== before.song) setPhase("no");
      before = now;
    });
  }, [open]);

  useSummon("hidden", () => setPhase("playing"));
  useEffect(() => {
    if (phase !== "waiting") return;
    const timer = window.setTimeout(() => setPhase("playing"), HIDDEN_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    if (phase !== "playing") return;
    const volume = usePlayerStore.getState().volumePercent / 100;
    if (volume <= 0) return setPhase("no");
    let box: Instrument;
    try {
      box = new Instrument();
    } catch {
      return setPhase("no");
    }
    box.setVolume(volume * LOUDNESS);
    let timer = 0;
    const next = (i: number) => {
      if (i === LULLABY.length) return void (timer = window.setTimeout(() => setPhase("no"), 4000));
      const [note, beats] = LULLABY[i];
      // An octave up, like the small comb of a music box
      box.play(note + 12, "bells", { strength: 0.55 });
      timer = window.setTimeout(() => next(i + 1), beats * LULLABY_BEAT_MS);
    };
    next(0);
    return () => {
      window.clearTimeout(timer);
      box.close();
    };
  }, [phase]);

  if (!open || phase !== "playing") return null;
  return (
    <InBackdrop>
      <Met id="hidden" />
      <p role="status" className="party-hidden">A hidden track</p>
    </InBackdrop>
  );
}
