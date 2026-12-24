import { compact, plainTitle, type CreditedSong } from "@/lib/credits/musicbrainz";
import type { BpmResult } from "../../../worker/bpm";

/** Glint's own server asks GetSongBPM, because that needs a key that can't be put in the app. */
const API = "https://glintmedia.app/api/bpm";

/** "A, B" can be two artists, or one like "Earth, Wind & Fire". */
const artistsOf = (artist: string) => {
  const whole = artist.replace(/\s+(feat|ft|featuring)\b.*$/i, "").trim();
  return [...new Set([whole, whole.split(/[,;]/)[0].trim()])].filter((name) => name && !/^unknown artist$/i.test(name));
};

/** GetSongBPM finds "Beyonce" and "Don't", but not "Beyoncé" or "Don’t". */
const searchable = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").replace(/[‘’]/g, "'");

/** The same title by the same artist, on the same album if there's a choice. GetSongBPM doesn't know lengths. */
export function pickBpm(found: BpmResult[], song: Pick<CreditedSong, "title" | "artist" | "album">): BpmResult | null {
  const title = compact(song.title);
  const artists = artistsOf(song.artist).map(compact);
  const album = compact(song.album);
  const matches = found.filter((r) => compact(r.title) === title && artists.includes(compact(r.artist)));
  return matches.find((r) => album && compact(r.album) === album) ?? matches[0] ?? null;
}

export async function findBpm(song: Pick<CreditedSong, "title" | "artist" | "album">): Promise<BpmResult | null> {
  if (!song.title.trim()) return null;
  for (const artist of artistsOf(song.artist)) {
    const query = new URLSearchParams({ title: searchable(plainTitle(song.title)), artist: searchable(artist) });
    let res: Response;
    try {
      res = await fetch(`${API}?${query}`, { signal: AbortSignal.timeout(20_000) });
    } catch {
      throw new Error("Glint couldn't look up the BPM and key.");
    }
    if (!res.ok) throw new Error(res.status === 429 ? "Too many lookups. Wait a minute." : "BPM and key aren't available right now.");
    const match = pickBpm(((await res.json()) as { results: BpmResult[] }).results, song);
    if (match) return match;
  }
  return null;
}
