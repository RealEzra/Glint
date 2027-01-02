/** Whether a song that isn't playing has words with times, looked for in the same places as when it plays. */
import { getDemoLyrics } from "@/lib/demo/demoData";
import { getDemoLibraryLyrics } from "@/lib/demo/demoLibrary";
import { fakesMusic } from "@/lib/dev/simulating";
import { canReadSongFiles, readSongLyrics } from "@/lib/local/songFile";
import type { LocalTrack } from "@/lib/local/types";
import { readLocalLyrics } from "@/lib/lyrics/localLyrics";
import { fetchLyrics, type LyricsResult } from "@/lib/lyrics/lrclib";
import { findSong, readChosen } from "@/lib/lyrics/songLyrics";
import { isDemoMode } from "@/lib/runtime";
import { useSongLyricsStore } from "@/store/songLyricsStore";

const timed = (lyrics: LyricsResult | null | undefined) => Boolean(lyrics?.syncedLines.length);

/** The words of the songs that Glint brings along for the demo. */
export const demoWords = ({ title, artist }: { title: string; artist: string }) => getDemoLyrics(title, artist) ?? getDemoLibraryLyrics(title, artist);

/** Null when LRCLIB couldn't say, or takes longer than `withinMs`. */
export async function hasTimedWords(track: LocalTrack, withinMs: number): Promise<boolean | null> {
  const chosen = findSong(useSongLyricsStore.getState().songs, track)?.lyrics;
  if (chosen) return timed(readChosen(chosen));
  const artistName = track.artist.split(/,\s*|;\s*/)[0].trim();
  const look = async () => {
    if (canReadSongFiles() && timed(readLocalLyrics(await readSongLyrics(track.path)))) return true;
    if ((isDemoMode() || fakesMusic()) && timed(demoWords({ title: track.title, artist: artistName }))) return true;
    return timed(await fetchLyrics({ trackName: track.title, artistName: artistName.toLowerCase() === "unknown artist" ? "" : artistName, albumName: track.album || undefined, durationMs: track.durationMs }));
  };
  return Promise.race([look().catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), withinMs))]);
}
