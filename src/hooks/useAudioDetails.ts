import { useEffect, useState } from "react";
import { readAudioDetails, type AudioDetails } from "@/lib/android/phone";
import { isAndroidRuntime } from "@/lib/runtime";

const EVERY_MS = 10_000;

/** The phone's sound output, such as "LDAC · 96kHz · 24-bit". Always null outside the Android app. */
export function useAudioDetails(active: boolean): AudioDetails | null {
  const [details, setDetails] = useState<AudioDetails | null>(null);
  useEffect(() => {
    if (!active || !isAndroidRuntime()) return;
    let stopped = false;
    let timer = 0;
    // Wait for each answer before asking again, so slow phones never build up a queue
    const read = async () => {
      if (!document.hidden) {
        const next = await readAudioDetails().catch(() => null);
        if (stopped) return;
        setDetails(next?.badge ? next : null);
      }
      timer = window.setTimeout(read, EVERY_MS);
    };
    void read();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [active]);
  return details;
}
