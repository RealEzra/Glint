import { useEffect, useState } from "react";
import { readAudioDetails, type AudioDetails } from "@/lib/android/phone";
import { isAndroidRuntime } from "@/lib/runtime";
import { usePlayerStore } from "@/store/playerStore";

/** Bluetooth headphones settle on a codec a moment after they connect, so it looks twice. */
const AFTER_OUTPUT_MS = [300, 3000];
/** Another song can come with another sample rate, once its sound has started. */
const AFTER_SONG_MS = [1500];

/** The phone's sound output, such as "LDAC · 96kHz · 24-bit". Always null outside the Android app. */
export function useAudioDetails(active: boolean): AudioDetails | null {
  const [details, setDetails] = useState<AudioDetails | null>(null);
  useEffect(() => {
    if (!active || !isAndroidRuntime()) return;
    let stopped = false;
    let timers: number[] = [];
    let last = Promise.resolve();
    // One at a time. With Shizuku each one starts a command on the phone, so it only looks when something changed.
    const read = () => {
      last = last.then(async () => {
        if (stopped || document.hidden) return;
        const next = await readAudioDetails().catch(() => null);
        if (!stopped) setDetails(next?.badge ? next : null);
      });
    };
    const readAfter = (delays: number[]) => {
      timers.forEach(window.clearTimeout);
      timers = delays.map((ms) => window.setTimeout(read, ms));
    };
    const onOutput = () => readAfter(AFTER_OUTPUT_MS);
    read();
    window.addEventListener("glint-audio-output", onOutput);
    document.addEventListener("visibilitychange", onOutput);
    const offSong = usePlayerStore.subscribe((now, before) => {
      if (now.isPlaying !== before.isPlaying || now.track?.title !== before.track?.title || now.track?.artist !== before.track?.artist) readAfter(AFTER_SONG_MS);
    });
    return () => {
      stopped = true;
      timers.forEach(window.clearTimeout);
      window.removeEventListener("glint-audio-output", onOutput);
      document.removeEventListener("visibilitychange", onOutput);
      offSong();
    };
  }, [active]);
  return details;
}
