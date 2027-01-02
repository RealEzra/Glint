import type { LyricsResult } from "@/lib/lyrics/lrclib";
import { toLrc } from "@/lib/lyrics/songLyrics";

export interface NamedLyrics {
  title: string;
  artist: string;
  album?: string;
  durationMs: number;
  /** The music file, when it's on this device. */
  path?: string;
}

/** Without what Windows doesn't allow in the name of a file. */
export const safeName = (name: string) => name.replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ").replace(/\s+/g, " ").replace(/^[\s.]+|[\s.]+$/g, "").slice(0, 120);

/** Players look for lyrics next to a song under the same name. */
function nameFor({ title, artist, path }: NamedLyrics): string {
  const file = path?.match(/([^\\/]+)\.\w{2,5}$/)?.[1];
  return safeName(file ?? [artist, title].filter(Boolean).join(" - ")) || "lyrics";
}

/** Lyrics as a file, with their timing as it is in Glint now. Without timing it's plain text. */
export function lyricsFile(song: NamedLyrics, lyrics: LyricsResult): { name: string; text: string } {
  const words = toLrc(lyrics).trim();
  if (lyrics.syncedLines.length === 0) return { name: `${nameFor(song)}.txt`, text: `${words}\n` };
  const seconds = Math.round(song.durationMs / 1000);
  const notes: [string, string | undefined][] = [
    ["ti", song.title],
    ["ar", song.artist],
    ["al", song.album],
    ["length", seconds > 0 ? `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}` : ""],
  ];
  const about = notes.flatMap(([key, value]) => (value?.trim() ? [`[${key}:${value.replace(/\s+/g, " ").trim()}]`] : []));
  return { name: `${nameFor(song)}.lrc`, text: `${[...about, "", words].join("\n")}\n` };
}
