import { compact, plainTitle, readSongNames, readVersion, withoutLive } from "@/lib/songName";

export interface CreditedSong {
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  /** The recording's own code, when the music file has it. */
  isrc?: string | null;
  /** The recording's ID on MusicBrainz, when the music file has it. */
  musicBrainzId?: string | null;
  /** The length comes from the music file. Other apps may leave out the part that fades into the next song. */
  fromFile?: boolean;
}

export interface OnlineCredits {
  url: string;
  credits: { role: string; names: string[] }[];
}

interface FoundRecording {
  id: string;
  title: string;
  /** In milliseconds. */
  length?: number | null;
  /** What tells it apart from others with the same name. */
  disambiguation?: string;
  video?: boolean | null;
  isrcs?: string[];
  releases?: { title: string }[];
}

interface Relation {
  type: string;
  attributes?: string[];
  "target-credit"?: string;
  artist?: { name: string };
  work?: { relations?: Relation[] };
}

interface Recording {
  id: string;
  relations?: Relation[];
}

/** Asks MusicBrainz for something under /ws/2/recording. */
export type Ask = (path: string) => Promise<unknown>;

/** How far apart two lengths of the same recording can be. */
const LENGTH_SLACK_MS = 4000;
/** Spotify reports songs shorter by its crossfade, which can be up to 12 seconds. */
const CROSSFADE_MS = 12_000;

const quoted = (text: string) => `"${text.replace(/[\\"]/g, "\\$&")}"`;
const cleanIsrc = (isrc?: string | null) => isrc?.toUpperCase().replace(/[^A-Z0-9]/g, "").match(/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/)?.[0];

/** The search for a song, or null when too little is known to tell it from others. */
export function searchFor({ title, artist, album, durationMs, isrc, fromFile }: CreditedSong): string | null {
  const code = cleanIsrc(isrc);
  const whole = artist.replace(/\s+(feat|ft|featuring)\b.*$/i, "").trim();
  // Spotify's "Song - Someone Remix" is "Song (Someone remix)" there, and a dash on its own finds nothing
  const byName = [`+recording:${quoted(plainTitle(title).replace(/\s+[-–—]+\s+/g, " "))}`];
  if (whole && !/^unknown artist$/i.test(whole)) {
    // "A, B" can be two artists, or one like "Earth, Wind & Fire"
    const first = whole.split(/[,;]/)[0].trim();
    byName.push(first && first !== whole ? `+artist:(${quoted(whole)} OR ${quoted(first)})` : `+artist:${quoted(whole)}`);
  }
  if (durationMs > 0) {
    const ms = Math.round(durationMs);
    byName.push(`+dur:[${Math.max(0, ms - LENGTH_SLACK_MS)} TO ${ms + LENGTH_SLACK_MS + (fromFile ? 0 : CROSSFADE_MS)}]`);
  }
  // Without all three, a cover or live version could be mistaken for this song. The album can stand in for the length.
  const hasLength = durationMs > 0;
  const named = title.trim() && byName.length === (hasLength ? 3 : 2) && (hasLength || album.trim());
  if (named && album.trim()) byName.push(`${hasLength ? "" : "+"}release:${quoted(album.trim())}`);
  if (code && named) return `isrc:${code} OR (${byName.join(" ")})`;
  if (code) return `isrc:${code}`;
  return named ? byName.join(" ") : null;
}

/** What MusicBrainz notes about other versions, such as "live, 1986-07-12: Wembley Stadium". */
const OTHER_VERSION = /\b(live|karaoke|instrumental|acoustic|demo|remix|mix|rehearsal|outtake|alternate|drumless|cover|cast|tribute)\b/i;
/** How far lengths may be apart to surely be the same edit. */
const SAME_LENGTH_MS = 3000;

/**
 * The recordings that are this song, best first. The same code wins, then the same length, then the same album.
 * Among equals, the one on the most releases has the most complete credits.
 */
export function rankRecordings(found: FoundRecording[], song: CreditedSong): string[] {
  const code = cleanIsrc(song.isrc);
  const title = compact(song.title);
  const album = compact(song.album);
  const isOther = OTHER_VERSION.test(`${song.title} ${song.album}`);
  const isLive = readVersion(song.title, song.album).live;
  const hasCode = (r: FoundRecording) => Boolean(code && r.isrcs?.includes(code));
  const onAlbum = (r: FoundRecording) => Boolean(album) && (r.releases ?? []).some((x) => compact(x.title) === album);
  const fits = (r: FoundRecording) => {
    if (r.video) return false;
    // In dance music, the "original mix" is the song itself
    const note = (r.disambiguation ?? "").replace(/\b(original|album|stereo|mono) mix\b/gi, "");
    if (compact(r.title) !== title) {
      // "Song (Live)" is "Song" with a note there
      if (!isLive || compact(withoutLive(song.title)) !== compact(withoutLive(r.title))) return false;
    }
    if (isLive) return readVersion(`${r.title} ${note}`).live || onAlbum(r);
    return isOther || !OTHER_VERSION.test(note);
  };
  const score = (r: FoundRecording) => {
    const sameLength = Boolean(song.durationMs > 0 && r.length && Math.abs(r.length - song.durationMs) <= SAME_LENGTH_MS);
    return (hasCode(r) ? 1e9 : 0) + (sameLength ? 1e7 : 0) + (onAlbum(r) ? 1e6 : 0) + (r.releases?.length ?? 0);
  };
  return found
    .filter((r) => hasCode(r) || (fits(r) && (song.durationMs > 0 || onAlbum(r))))
    .sort((a, b) => score(b) - score(a))
    .map((r) => r.id);
}

/** Roles in the order they're listed. Business roles, such as copyright and booking, are left out. */
const ROLES: Record<string, string> = {
  writer: "Writer",
  composer: "Composer",
  lyricist: "Lyricist",
  librettist: "Librettist",
  translator: "Translator",
  producer: "Producer",
  vocal: "Vocals",
  performer: "Performer",
  "performing orchestra": "Orchestra",
  conductor: "Conductor",
  "chorus master": "Choir director",
  concertmaster: "Concertmaster",
  instrument: "Instruments",
  programming: "Programming",
  arranger: "Arranger",
  "instrument arranger": "Arranger",
  "vocal arranger": "Vocal arranger",
  orchestrator: "Orchestrator",
  remixer: "Remixer",
  "mix-DJ": "DJ mix",
  mix: "Mix engineer",
  mastering: "Mastering engineer",
  recording: "Recording engineer",
  balance: "Balance engineer",
  editor: "Editor",
  sound: "Sound engineer",
  audio: "Audio engineer",
  engineer: "Engineer",
};
const ROLE_ORDER = Object.keys(ROLES);
/** These change the role. Others, such as "guest" and "solo", only describe it. */
const LEVELS = ["executive", "co", "assistant", "associate", "additional"];

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

function rolesOf({ type, attributes = [] }: Relation): string[] {
  const role = ROLES[type];
  if (type === "instrument" || type === "vocal") {
    const parts = attributes
      .filter((a) => !LEVELS.includes(a) && !["guest", "solo", "minor"].includes(a))
      // "drums (drum set)" is only drums, and "other vocals" says no more than vocals
      .map((a) => (a === "other vocals" ? role : capital(a.replace(/\s*\(.*\)$/, ""))));
    return parts.length > 0 ? parts : [role];
  }
  const level = LEVELS.find((l) => attributes.includes(l));
  if (!level) return [role];
  return [level === "co" ? `Co-${role.toLowerCase()}` : `${capital(level)} ${role.toLowerCase()}`];
}

export function readCredits(recording: Recording): OnlineCredits {
  const own = recording.relations ?? [];
  // Writers belong to the song itself, which every recording of it shares
  const all = [...own, ...own.filter((r) => r.type === "performance").flatMap((r) => r.work?.relations ?? [])];
  const known = all.filter((r) => r.artist && ROLE_ORDER.includes(r.type));
  known.sort((a, b) => ROLE_ORDER.indexOf(a.type) - ROLE_ORDER.indexOf(b.type));

  const byRole = new Map<string, Set<string>>();
  for (const relation of known) {
    for (const role of rolesOf(relation)) {
      const names = byRole.get(role) ?? new Set();
      byRole.set(role, names.add(relation["target-credit"] || relation.artist!.name));
    }
  }
  return {
    url: `https://musicbrainz.org/recording/${recording.id}`,
    credits: [...byRole].map(([role, names]) => ({ role, names: [...names] })),
  };
}

/** Songs often have several recordings, and people add the credits to only one of them. */
const MAX_RECORDINGS = 3;

const cleanId = (id?: string | null) => id?.trim().toLowerCase().match(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/)?.[0];

/** Null when MusicBrainz has no recording that surely is this song. */
export async function findCredits(song: CreditedSong, ask: Ask): Promise<OnlineCredits | null> {
  /** The best match so far, though nobody has added credits to it. */
  let empty: OnlineCredits | null = null;
  const tried = new Set<string>();
  const load = async (id: string): Promise<OnlineCredits | null> => {
    tried.add(id);
    const found = readCredits((await ask(`/${id}?inc=artist-rels+work-rels+work-level-rels&fmt=json`)) as Recording);
    if (found.credits.length > 0) return found;
    empty ??= found;
    return null;
  };

  const known = cleanId(song.musicBrainzId);
  if (known) {
    try {
      const found = await load(known);
      if (found) return found;
    } catch (err) {
      // The file may have an ID that MusicBrainz has since removed
      if (!(err instanceof MissingError)) throw err;
    }
  }

  // Without an album it may be a video, whose title is worth reading first
  const given = { title: song.title, artist: song.artist };
  const read = readSongNames(song.title, song.artist, song.album);
  const names = song.album ? [given, ...read] : [...read, given];
  const asked = new Set<string>();
  for (const name of names) {
    // A title that lost its "live" still has to match a live recording
    const query = searchFor({ ...song, ...name });
    if (!query || asked.has(query)) continue;
    asked.add(query);
    const found = (await ask(`?${new URLSearchParams({ query, limit: "100", fmt: "json" })}`)) as { recordings?: FoundRecording[] };
    const live = readVersion(song.title, song.album).live && !readVersion(name.title).live;
    const ids = rankRecordings(found.recordings ?? [], { ...song, ...name, ...(live && { title: `${name.title} (live)` }) });
    for (const id of ids.filter((id) => !tried.has(id)).slice(0, MAX_RECORDINGS)) {
      const credits = await load(id);
      if (credits) return credits;
    }
    if (ids.length > 0) break;
  }
  return empty;
}

export interface Answer {
  status: number;
  body: string;
  /** In seconds, when MusicBrainz says how long to wait. */
  retryAfter?: number | null;
}

class MissingError extends Error {}

/** MusicBrainz allows one request a second, and answers 503 when it's busy, which is often. */
const GAP_MS = 1100;
/** Waits before asking again. It's busy with everyone, so asking quickly rarely helps. */
const BUSY_WAITS_MS = [1000, 2000, 4000, 8000];
const LONGEST_WAIT_MS = 15_000;

const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((done) => {
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", () => (clearTimeout(timer), done()), { once: true });
  });

/** Asks one thing at a time. With a signal, what's no longer needed is never sent. */
export function politely(send: (path: string) => Promise<Answer>, wait: (ms: number, signal?: AbortSignal) => Promise<void> = pause) {
  let queue: Promise<unknown> = Promise.resolve();
  const next = (path: string, signal?: AbortSignal) => {
    let sent = false;
    const answer = queue.then(() => {
      signal?.throwIfAborted();
      sent = true;
      return send(path);
    });
    queue = answer.catch(() => {}).then(() => (sent ? wait(GAP_MS) : undefined));
    return answer;
  };
  return async (path: string, signal?: AbortSignal): Promise<unknown> => {
    for (let tries = 0; ; tries++) {
      const { status, body, retryAfter } = await next(path, signal);
      if (status === 200) return JSON.parse(body);
      if (status === 404) throw new MissingError("MusicBrainz doesn't have this recording anymore.");
      if (status !== 503 && status !== 429) throw new Error(`MusicBrainz answered with an error (${status}).`);
      if (tries === BUSY_WAITS_MS.length) throw new Error("MusicBrainz is busy right now.");
      await wait(Math.min(LONGEST_WAIT_MS, Math.max(BUSY_WAITS_MS[tries], (retryAfter ?? 0) * 1000)), signal);
    }
  };
}
