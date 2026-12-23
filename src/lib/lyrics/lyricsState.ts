import type { LyricsResult } from "@/lib/lyrics/lrclib";

export type LyricsAvailability = "idle" | "loading" | "missing" | "instrumental" | "synced";

/** What a single-line lyric widget should show for the current track. */
export function getLyricsAvailability(input: {
  hasTrack: boolean;
  isLoading: boolean;
  lyrics: LyricsResult | null | undefined;
}): LyricsAvailability {
  if (!input.hasTrack) return "idle";
  if (input.isLoading) return "loading";
  if (input.lyrics?.instrumental) return "instrumental";
  if (!input.lyrics || input.lyrics.syncedLines.length === 0) return "missing";
  return "synced";
}
