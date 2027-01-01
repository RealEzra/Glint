import type { CreditedSong } from "@/lib/credits/musicbrainz";
import { compact, plainTitle, readSongNames, readVersion, sameVersion } from "@/lib/songName";
import type { BpmResult } from "../../../worker/bpm";

/** Glint's own server asks GetSongBPM, because that needs a key that can't be put in the app. */
const API = "https://glintmedia.app/api/bpm";

/** "A, B" can be two artists, or one like "Earth, Wind & Fire". */
const artistsOf = (artist: string) => {
  const whole = artist.replace(/\s+(feat|ft|featuring)\b.*$/i, "").trim();
  return [...new Set([whole, whole.split(/[,;]/)[0].trim()])].filter((name) => name && !/^unknown artist$/i.test(name));
};

/** GetSongBPM finds "Beyonce" and "Don't", but not "Beyoncé" or "Don’t". */
const searchable = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[‐-―]/g, "-");

/** The first of several, who GetSongBPM often lists the song under: "Queen" for "Queen & David Bowie". */
const firstOf = (artist: string) => artist.split(/\s+(?:&|\+|x|and)\s+/i)[0].trim();

/** Everyone shares a limit of lookups, so a song nobody knows can't use up many. */
const MAX_LOOKUPS = 4;

/** What to ask for, as the player says it first. After that come the names that videos and untagged files may mean. */
function lookupsFor({ title, artist, album }: Pick<CreditedSong, "title" | "artist" | "album">) {
  const version = readVersion(title);
  const names = [
    ...artistsOf(artist).map((name) => ({ title, artist: name })),
    ...readSongNames(title, artist, album).filter((n) => {
      // A remix or live version isn't always at the original's speed
      const theirs = readVersion(n.title);
      return sameVersion(theirs, version) && theirs.live === version.live;
    }),
  ];
  // "Sunflower - Spider-Man: Into the Spider-Verse" is only "Sunflower" there
  const [song, after] = album ? title.split(/\s+[-–—]\s+(.+)$/) : [title];
  const note = after ? readVersion(after) : null;
  if (note && !note.kind && !note.live && !note.part) names.push(...artistsOf(artist).map((name) => ({ title: song, artist: name })));
  const both = names.flatMap((n) => [n, { ...n, artist: firstOf(n.artist) }]).filter((n) => n.artist);
  const keyOf = (n: { title: string; artist: string }) => `${searchable(plainTitle(n.title))}|${searchable(n.artist)}`.toLowerCase();
  return both.filter((n, i) => both.findIndex((o) => keyOf(o) === keyOf(n)) === i).slice(0, MAX_LOOKUPS);
}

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
  for (const name of lookupsFor(song)) {
    const query = new URLSearchParams({ title: searchable(plainTitle(name.title)), artist: searchable(name.artist) });
    let res: Response;
    try {
      res = await fetch(`${API}?${query}`, { signal: AbortSignal.timeout(20_000) });
    } catch {
      throw new Error("Glint couldn't look up the BPM and key.");
    }
    if (!res.ok) throw new Error(res.status === 429 ? "Too many lookups. Wait a minute." : "BPM and key aren't available right now.");
    const results = ((await res.json()) as { results: BpmResult[] }).results;
    // Someone may be listed with or without the others they made the song with
    const match = pickBpm(results, { ...song, title: name.title }) ?? pickBpm(results, { ...song, ...name });
    if (match) return match;
  }
  return null;
}
