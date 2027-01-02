import { useEffect, useState } from "react";
import { useMet } from "@/components/party/Met";
import { calendarNow } from "@/lib/clock";
import { simulations } from "@/lib/dev/simulating";
import { HIDDEN_AFTER_MS, justEnded } from "@/lib/party/eggs";
import { boxTune, countHeard, timesHeard } from "@/lib/party/musicBox";
import { usePartyStore } from "@/lib/party/partyStore";
import { keyNow } from "@/lib/party/shelfTune";
import { useSummon } from "@/lib/party/summon";
import { Instrument } from "@/lib/studio/instrument";
import { useAppStore } from "@/store/appStore";
import { useExtrasStore } from "@/store/extrasStore";
import { usePlayerStore } from "@/store/playerStore";

/** Much quieter than the music was, since nobody expects it. */
const LOUDNESS = 0.35;
/** Whoever plays along in Keys goes first. After this long without a note, the music box goes on. */
const LISTENS_MS = 1800;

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

  // Keys is in the Studio, and the music box can be heard there too
  const stays = useAppStore((s) => s.route.type === "studio");
  const here = open || (stays && phase === "playing");
  useEffect(() => {
    if (!here) return setPhase("no");
    let before = listening();
    return usePlayerStore.subscribe(() => {
      const now = listening();
      if (justEnded(before, now)) setPhase("waiting");
      else if (now.isPlaying || now.song !== before.song) setPhase("no");
      before = now;
    });
  }, [here]);

  useSummon("hidden", () => setPhase("playing"));
  useEffect(() => {
    if (phase !== "waiting") return;
    // Nobody wants a music box out of a window they put away
    const timer = window.setTimeout(() => setPhase(document.hidden ? "no" : "playing"), HIDDEN_AFTER_MS);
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
    // In the key of the song that ended
    const { key, cents } = keyNow();
    const tune = boxTune(timesHeard(), calendarNow(), key);
    if (simulations().length === 0) countHeard();
    const next = (i: number) => {
      if (i === tune.length) return void (timer = window.setTimeout(() => setPhase("no"), 4000));
      const played = usePlayerStore.getState().along()?.sound?.playedAt ?? -Infinity;
      const waits = played + LISTENS_MS - performance.now();
      if (waits > 0) return void (timer = window.setTimeout(() => next(i), waits));
      box.play(tune[i].note, "bells", { cents, strength: 0.55 });
      timer = window.setTimeout(() => next(i + 1), tune[i].ms);
    };
    next(0);
    return () => {
      window.clearTimeout(timer);
      box.close();
    };
  }, [phase]);

  const plays = here && phase === "playing";
  useMet("hidden", plays);
  // Under the title, where no layout covers it
  useEffect(() => {
    const song = usePlayerStore.getState().track?.id;
    if (!plays || !song) return;
    const { note: before, setNote } = usePartyStore.getState();
    const note = { song, text: "A hidden track" };
    setNote(note);
    return () => {
      if (usePartyStore.getState().note === note) setNote(before);
    };
  }, [plays]);
  return null;
}
