import { useLyrics } from "@/hooks/useLyrics";
import { partOfLines, verseAt } from "@/lib/lyrics/verse";
import { useAppStore } from "@/store/appStore";
import { useExtrasStore } from "@/store/extrasStore";
import { useJamStore } from "@/store/jamStore";
import { usePlayerStore } from "@/store/playerStore";

/** Repeats lines of the playing song. Null without timed lyrics, and in a Jam, where it would take everyone back each time. */
export function useLyricLoop() {
  const track = usePlayerStore((s) => s.track);
  const alone = useJamStore((s) => s.phase === "off");
  const { data } = useLyrics(track, Boolean(track));
  if (!track || !alone || !data?.syncedLines.length) return null;
  const { syncedLines, plainLyrics } = data;

  /** From one line to another, by their times. False when that's too short to repeat. */
  const repeat = (first: number, last: number): boolean => {
    const part = partOfLines(syncedLines, first, last, track.durationMs, useAppStore.getState().lyricsOffsetMs);
    if (!part) return false;
    useExtrasStore.getState().setLoop(track.id, part.from, part.to);
    void usePlayerStore.getState().seek(part.from);
    return true;
  };
  const repeatVerse = (): boolean => {
    const at = usePlayerStore.getState().progressMs + useAppStore.getState().lyricsOffsetMs;
    const verse = verseAt(syncedLines, plainLyrics, at);
    return verse !== null && repeat(verse.first, verse.last);
  };
  return { repeat, repeatVerse };
}
