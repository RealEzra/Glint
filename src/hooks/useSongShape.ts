import { useEffect, useState } from "react";
import { barsOf } from "@/lib/local/measured";
import { canMeasure, measureSong } from "@/lib/local/measureSong";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** Someone who skips through songs doesn't need them all. */
const WAIT_MS = 1500;

/** How loud each part of the playing song is, when that's turned on and Glint plays the file itself. */
export function useSongShape(): number[] | null {
  const on = useAppStore((s) => s.seekShape);
  const path = usePlayerStore((s) => (on && s.track ? s.localPlaying()?.path : undefined));
  const [shape, setShape] = useState<{ path: string; bars: number[] } | null>(null);
  useEffect(() => {
    const track = usePlayerStore.getState().localPlaying();
    if (!path || track?.path !== path || !canMeasure(track)) return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = async () => {
      const bars = await barsOf(track);
      if (!gone && bars) setShape({ path, bars });
      return Boolean(bars);
    };
    void show().then((known) => {
      if (known || gone) return;
      timer = setTimeout(() => void measureSong(track).then(() => !gone && show()), WAIT_MS);
    });
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [path]);
  return shape && shape.path === path && shape.bars.length > 0 ? shape.bars : null;
}
