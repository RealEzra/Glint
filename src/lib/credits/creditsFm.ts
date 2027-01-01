/**
 * Song credits from credits.fm, which brings together what publishers, Discogs and MusicBrainz know.
 * It needs no key. Its data is CC BY 4.0, so Glint names it below the credits.
 */
import { type CreditGroup, groupOf, groupPeople } from "@/lib/credits/people";
import { compact, readSongNames, readVersion } from "@/lib/songName";

export interface CreditedSong {
  title: string;
  artist: string;
  album: string;
  /** The recording's own code, when the music file has it. */
  isrc?: string | null;
}

export interface OnlineCredits {
  groups: CreditGroup[];
}

interface FoundRecording {
  isrc: string;
  title: string;
  artist_names?: string[];
}

export interface Recording {
  isrc: string;
  artist_names?: string[];
  songwriters?: { name: string; role?: string | null }[];
  performers?: Performer[];
}

interface Performer {
  name: string;
  role?: string | null;
  attributes?: string[] | null;
  /** More than one source says so, or a trusted one. */
  verified?: boolean | null;
}

/** Asks for something under the API's address. With a body it's a POST. */
export type Ask = (path: string, body?: unknown) => Promise<unknown>;

const API = "https://api.credits.fm/v1";
/** Songs come out many times, and only some of the copies have everyone. */
const MAX_COPIES = 12;
/** How many to ask for one by one when a whole batch isn't allowed right now. */
const MAX_SINGLE = 4;
/** Everyone shares the internet address' limit of 30 searches a minute. */
const MAX_SEARCHES = 3;

export const cleanIsrc = (isrc?: string | null) => isrc?.toUpperCase().replace(/[^A-Z0-9]/g, "").match(/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/)?.[0];

const withoutFeat = (artist: string) => artist.replace(/\s+(feat|ft|featuring)\b.*$/i, "").trim();

/** Whether the artists are the same. "A, B" can be two artists, or one like "Earth, Wind & Fire". */
function sameArtist(found: string[], artist: string): boolean {
  const names = found.map(compact);
  const whole = withoutFeat(artist);
  const parts = whole.split(/\s*[,;]\s*|\s+(?:&|\+|x|and)\s+/i).map(compact).filter(Boolean);
  if ([compact(whole), compact(whole.split(/[,;]/)[0])].some((name) => name && names.includes(name))) return true;
  return names.join("") === compact(whole) || (parts.length > 1 && names.length > 0 && names.every((name) => parts.includes(name)));
}

export interface Copies {
  isrcs: string[];
  /** The song was only found without its "live", so other people may play on it. */
  otherVersion: boolean;
}

/** The codes of every copy of a song, or null when nobody has it. */
export async function findCopies(song: CreditedSong, ask: Ask): Promise<Copies | null> {
  const given = { title: song.title.trim(), artist: withoutFeat(song.artist) };
  const read = readSongNames(song.title, song.artist, song.album);
  // Without an album it may be a video, whose title is worth reading first
  const names = (song.album ? [given, ...read] : [...read, given]).filter((n) => n.title && n.artist && !/^unknown artist$/i.test(n.artist));
  const asked = new Set<string>();
  for (const name of names) {
    const key = `${compact(name.title)}|${compact(name.artist)}`;
    if (asked.has(key)) continue;
    if (asked.size === MAX_SEARCHES) break;
    asked.add(key);
    const found = (await ask(`/search?${new URLSearchParams({ q: `${name.title} ${name.artist}`, limit: "25" })}`)) as { recordings?: { items?: FoundRecording[] } } | null;
    const same = (found?.recordings?.items ?? []).filter((r) => r.isrc && compact(r.title) === compact(name.title) && sameArtist(r.artist_names ?? [], name.artist));
    if (same.length > 0) {
      return { isrcs: [...new Set(same.map((r) => r.isrc))].slice(0, MAX_COPIES), otherVersion: readVersion(song.title, song.album).live && !readVersion(name.title).live };
    }
  }
  return null;
}

/** Publishers send legal names in capitals. Short ones such as "SZA" are meant like that. */
export function readableName(name: string): string {
  // Some with one name are sent as "AYASE AYASE"
  const plain = name.replace(/\s+/g, " ").trim().replace(/^(\S+) \1$/i, "$1");
  if (plain !== plain.toUpperCase() || (plain.length <= 4 && !plain.includes(" "))) return plain;
  return plain
    .toLowerCase()
    .replace(/(^|[\s\-'’.(])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())
    .replace(/\bMc(\p{Ll})/gu, (_, letter: string) => `Mc${letter.toUpperCase()}`)
    .replace(/\b(Ii|Iii|Iv)\b/g, (numeral) => numeral.toUpperCase());
}

const writersOf = (r: Recording) => [...new Set((r.songwriters ?? []).map((w) => w.name.trim().toUpperCase()).filter(Boolean))].sort().join("|");
const peopleOf = (r: Recording) => [...new Set((r.performers ?? []).map((p) => p.name))].sort();
const peopleIn = (r: Recording) => peopleOf(r).length;

/** Copies on box sets and DVDs list everyone who worked on those. Where someone is sure, the unsure ones are left out. */
function surePeople(performers: Performer[]): { name: string; role: string }[] {
  const all = performers.flatMap((p) => (p.attributes?.length ? p.attributes : [p.role ?? "performer"]).map((role) => ({ name: p.name, role, sure: p.verified === true })));
  // Mixing and mastering are often only known from one place, although the engineers are sure
  const kindOf = (role: string) => (groupOf(role) === "sound" ? role : groupOf(role));
  const sureKinds = new Set(all.filter((p) => p.sure).map((p) => kindOf(p.role)));
  return all.filter((p) => p.sure || !sureKinds.has(kindOf(p.role)));
}

/**
 * The credits of a song from all of its copies. Everyone who wrote it is the same on each, so what most copies say
 * is right. Who plays on it comes from the file's own copy, or from the longest list that many copies share.
 */
export function readCredits(copies: Recording[], own?: string, otherVersion = false): OnlineCredits | null {
  if (copies.length === 0) return null;
  const votes = new Map<string, number>();
  for (const copy of copies) {
    const writers = writersOf(copy);
    if (writers) votes.set(writers, (votes.get(writers) ?? 0) + (copy.isrc === own ? 1.5 : 1));
  }
  const most = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
  const writers = copies.find((c) => most && writersOf(c) === most)?.songwriters ?? [];
  const listOf = (c: Recording) => peopleOf(c).join("|");
  const score = (c: Recording) => (c.isrc === own && peopleIn(c) > 1 ? 1e6 : 0) + (writersOf(c) ? 1e4 : 0) + peopleIn(c) * copies.filter((o) => listOf(o) === listOf(c)).length;
  const main = [...copies].sort((a, b) => score(b) - score(a))[0];
  const entries = [
    ...writers.map((w) => ({ name: readableName(w.name), role: w.role === "Composer" ? "Composer" : w.role === "Lyricist" ? "Lyricist" : "Writer" })),
    ...(otherVersion ? [] : surePeople(main.performers ?? [])),
  ];
  // Only the artist is no more than the player already shows
  return entries.length > 0 && (writers.length > 0 || peopleIn(main) > 1) ? { groups: groupPeople(entries, main.artist_names) } : null;
}

async function readCopies(isrcs: string[], ask: Ask): Promise<Recording[]> {
  if (isrcs.length === 0) return [];
  let found: { isrcs?: Record<string, Recording | null> } | null;
  try {
    found = (await ask("/batch", { isrcs })) as typeof found;
  } catch (err) {
    if (!(err instanceof BusyError)) throw err;
    // Only two of those are allowed in half a minute, but single ones are counted apart
    const some = await Promise.all(isrcs.slice(0, MAX_SINGLE).map((isrc) => ask(`/isrc/${isrc}`) as Promise<Recording | null>));
    found = { isrcs: Object.fromEntries(some.map((copy, i) => [isrcs[i], copy])) };
  }
  return isrcs.flatMap((isrc) => {
    const copy = found?.isrcs?.[isrc];
    return copy ? [{ ...copy, isrc }] : [];
  });
}

/** Null when nobody has added credits for this song. */
export async function findCredits(song: CreditedSong, ask: Ask): Promise<OnlineCredits | null> {
  const own = cleanIsrc(song.isrc);
  const known = own ? await readCopies([own], ask) : [];
  if (known.some((copy) => writersOf(copy) && peopleIn(copy) > 1)) return readCredits(known, own);
  const copies = await findCopies(song, ask);
  const others = copies ? await readCopies(copies.isrcs.filter((isrc) => isrc !== own), ask) : [];
  return readCredits([...known, ...others], own, copies?.otherVersion && known.length === 0);
}

export class BusyError extends Error {}

const LONGEST_WAIT_MS = 15_000;
const MAX_TRIES = 3;

const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((done) => {
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", () => (clearTimeout(timer), done()), { once: true });
  });

/** Asks a service for JSON, and once more when it's busy. With a signal, what's no longer needed is stopped. */
export async function askService(name: string, url: string, options: { body?: unknown; signal?: AbortSignal; wait?: typeof pause } = {}): Promise<unknown> {
  const { body, signal, wait = pause } = options;
  for (let tries = 1; ; tries++) {
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(20_000);
    let res: Response;
    try {
      res = await fetch(url, {
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        ...(body !== undefined && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      });
    } catch (err) {
      signal?.throwIfAborted();
      console.warn(`${name}:`, err);
      throw new Error(`Glint couldn't reach ${name}.`);
    }
    if (res.ok) return res.json();
    if (res.status === 404) return null;
    if (res.status !== 429 && res.status !== 503) throw new Error(`${name} answered with an error (${res.status}).`);
    const seconds = Number(res.headers.get("Retry-After")) || 2 * tries;
    if (tries === MAX_TRIES || seconds * 1000 > LONGEST_WAIT_MS) throw new BusyError("Too many lookups. Wait a minute, then try again.");
    await wait(seconds * 1000, signal);
  }
}

export const creditsFm = (signal?: AbortSignal): Ask => (path, body) => askService("credits.fm", `${API}${path}`, { body, signal });
