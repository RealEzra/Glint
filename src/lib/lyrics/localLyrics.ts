import { type LyricsResult, parseSyncedLrc } from "@/lib/lyrics/lrclib";

/** Lyrics text saved with a song: a .lrc file next to it, and the lyrics inside the music file. */
export interface LocalLyricsText {
  file: string | null;
  tags: string | null;
  /** For songs on a music server. */
  server?: string | null;
}

/** Lyrics without the parts of the LRC format that aren't words. */
function plainText(text: string): string | null {
  const lines = text
    .split(/\r?\n/)
    .filter((line) => !/^\s*\[[a-z#]+:.*\]\s*$/i.test(line))
    .map((line) => line.trim());
  return lines.join("\n").trim() || null;
}

/** Prefers lyrics with timing, then the .lrc file. */
export function readLocalLyrics({ file, tags, server = null }: LocalLyricsText): LyricsResult | null {
  const found = ([["file", file], ["tags", tags], ["server", server]] as const).flatMap(([source, text]): LyricsResult[] => {
    if (!text) return [];
    const syncedLines = parseSyncedLrc(text);
    // Files with every line at 0:00 have no real timing
    const synced = syncedLines.some((l) => l.timeMs > 0);
    const plainLyrics = syncedLines.length > 0 ? syncedLines.map((l) => l.text).join("\n") : plainText(text);
    if (!plainLyrics) return [];
    return [{ id: 0, trackName: "", artistName: "", instrumental: false, syncedLines: synced ? syncedLines : [], plainLyrics, source }];
  });
  return found.find((l) => l.syncedLines.length > 0) ?? found[0] ?? null;
}

/** The person's own lyrics win, unless only LRCLIB has timing. */
export function pickLyrics(local: LyricsResult | null | undefined, online: LyricsResult | null | undefined): LyricsResult | null {
  if (!local) return online ?? null;
  if (local.syncedLines.length > 0) return local;
  return online && online.syncedLines.length > 0 ? online : local;
}

export function lyricsSourceName(lyrics: LyricsResult): string {
  if (lyrics.source === "own") return "what you added";
  if (lyrics.source === "server") return "your music server";
  return lyrics.source === "file" ? "your .lrc file" : lyrics.source === "tags" ? "the music file" : "LRCLIB";
}
