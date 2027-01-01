import type { LyricsResult } from "@/lib/lyrics/lrclib";
import type { Puzzle } from "@/lib/lyrics/proof";
import { toLrc } from "@/lib/lyrics/songLyrics";
import { invoke } from "@/lib/native";

/** Exactly what LRCLIB gets, and nothing else. */
export interface SharedLyrics {
  trackName: string;
  artistName: string;
  albumName: string;
  /** In seconds. */
  duration: number;
  plainLyrics: string;
  syncedLyrics: string;
}

interface Answer {
  status: number;
  body: string;
}

/** Only lyrics the person wrote or timed, and only with timing. The rest came from someone else. */
export const canShare = (lyrics: LyricsResult | null | undefined): lyrics is LyricsResult => lyrics?.source === "own" && lyrics.syncedLines.length > 1;

export function toShared(names: { title: string; artist: string; album: string }, durationMs: number, lyrics: LyricsResult): SharedLyrics {
  // Most players that use LRCLIB can't read the time of single words
  const lines = lyrics.syncedLines.map(({ timeMs, text }) => ({ timeMs, text }));
  return {
    trackName: names.title.trim(),
    artistName: names.artist.trim(),
    albumName: names.album.trim(),
    duration: Math.round(durationMs / 1000),
    plainLyrics: lines.map((l) => (l.text === "♪" ? "" : l.text)).join("\n").trim(),
    syncedLyrics: toLrc({ ...lyrics, syncedLines: lines }).replace(/^(\[[\d:.]+\])(?=\S)/gm, "$1 "),
  };
}

function check({ status, body }: Answer): string {
  if (status >= 200 && status < 300) return body;
  throw new Error(status === 429 || status >= 500 ? "LRCLIB is busy. Try again in a few minutes." : `LRCLIB didn't take the lyrics (${status}).`);
}

/** In a worker, because it keeps a processor busy for several seconds. */
function solve(puzzle: Puzzle, signal: AbortSignal): Promise<string> {
  const worker = new Worker(new URL("./proof.worker.ts", import.meta.url), { type: "module" });
  return new Promise<string>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<string | null>) => (data ? resolve(data) : reject(new Error("Glint couldn't solve LRCLIB's puzzle. Try again.")));
    worker.onerror = (e) => reject(new Error(e.message || "Glint couldn't solve LRCLIB's puzzle. Try again."));
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    worker.postMessage(puzzle);
  }).finally(() => worker.terminate());
}

/** Publishes lyrics on LRCLIB for everyone. Ask first. Nothing is published once it was stopped. */
export async function shareLyrics(shared: SharedLyrics, signal: AbortSignal, solvePuzzle = solve): Promise<void> {
  const puzzle = JSON.parse(check(await invoke<Answer>("get_lyrics_puzzle"))) as Puzzle;
  signal.throwIfAborted();
  const number = await solvePuzzle(puzzle, signal);
  signal.throwIfAborted();
  check(await invoke<Answer>("publish_lyrics", { token: `${puzzle.prefix}:${number}`, lyrics: JSON.stringify(shared) }));
}
