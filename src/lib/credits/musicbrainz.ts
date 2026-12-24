import { normalizeText } from "@/lib/local/libraryIndex";

export interface CreditedSong {
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  /** The recording's own code, when the music file has it. */
  isrc?: string | null;
  /** The length comes from the music file. Other apps may leave out the part that fades into the next song. */
  fromFile?: boolean;
}

export interface OnlineCredits {
  url: string;
  /** Such as "2013-05-17", or only a year. */
  firstReleased: string | null;
  credits: { role: string; names: string[] }[];
}

interface FoundRecording {
  id: string;
  title: string;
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
  "first-release-date"?: string;
  relations?: Relation[];
}

/** Asks MusicBrainz for something under /ws/2/recording. */
export type Ask = (path: string) => Promise<unknown>;

/** How far apart two lengths of the same recording can be. */
const LENGTH_SLACK_MS = 4000;
/** Spotify reports songs shorter by its crossfade, which can be up to 12 seconds. */
const CROSSFADE_MS = 12_000;

const EXTRA = "remaster(ed)?|radio edit|(single|album|original|explicit) version|mono|stereo|bonus track";

/** Players add things to titles that MusicBrainz keeps elsewhere, such as "- Remastered 2011" and "(feat. Someone)". */
export function plainTitle(title: string): string {
  const plain = title
    .replace(/\s*[([](feat|ft|featuring|with)\b\.?[^)\]]*[)\]]/gi, "")
    .replace(/\s+(feat|ft|featuring)\b\.?\s.*$/i, "")
    .replace(new RegExp(`\\s*[([][^)\\]]*\\b(${EXTRA})\\b[^)\\]]*[)\\]]`, "gi"), "")
    .replace(new RegExp(`\\s+[-–—]\\s+[^-–—]*\\b(${EXTRA})\\b.*$`, "i"), "")
    .trim();
  return plain || title.trim();
}

/** Ignores accents, capitals and punctuation, which are often typed differently. */
export function compact(text: string): string {
  const plain = normalizeText(plainTitle(text));
  return plain.replace(/[^\p{L}\p{N}]/gu, "") || plain;
}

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
  // Without all three, a cover or live version could be mistaken for this song
  const named = title.trim() && byName.length === 3;
  if (named && album.trim()) byName.push(`release:${quoted(album.trim())}`);
  if (code && named) return `isrc:${code} OR (${byName.join(" ")})`;
  if (code) return `isrc:${code}`;
  return named ? byName.join(" ") : null;
}

/** The same code wins, then the same album. Among equals, the one on the most releases has the most complete credits. */
export function pickRecording(found: FoundRecording[], song: CreditedSong): string | null {
  const code = cleanIsrc(song.isrc);
  const title = compact(song.title);
  const album = compact(song.album);
  const hasCode = (r: FoundRecording) => Boolean(code && r.isrcs?.includes(code));
  const score = (r: FoundRecording) => {
    const releases = r.releases ?? [];
    const sameAlbum = Boolean(album) && releases.some((x) => compact(x.title) === album);
    return (hasCode(r) ? 1e9 : 0) + (sameAlbum ? 1e6 : 0) + releases.length;
  };
  const matches = found.filter((r) => hasCode(r) || (!r.video && compact(r.title) === title));
  return matches.reduce<FoundRecording | null>((best, r) => (!best || score(r) > score(best) ? r : best), null)?.id ?? null;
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
    firstReleased: recording["first-release-date"] || null,
    credits: [...byRole].map(([role, names]) => ({ role, names: [...names] })),
  };
}

/** Null when MusicBrainz has no recording that surely is this song. */
export async function findCredits(song: CreditedSong, ask: Ask): Promise<OnlineCredits | null> {
  const query = searchFor(song);
  if (!query) return null;
  const found = (await ask(`?${new URLSearchParams({ query, limit: "100", fmt: "json" })}`)) as { recordings?: FoundRecording[] };
  const id = pickRecording(found.recordings ?? [], song);
  if (!id) return null;
  return readCredits((await ask(`/${id}?inc=artist-rels+work-rels+work-level-rels&fmt=json`)) as Recording);
}

export interface Answer {
  status: number;
  body: string;
}

/** MusicBrainz allows one request a second, and answers 503 when it's busy, which is often. */
const GAP_MS = 1100;
const TRIES = 5;

export function politely(send: (path: string) => Promise<Answer>, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Ask {
  let queue: Promise<unknown> = Promise.resolve();
  const next = (path: string) => {
    const answer = queue.then(() => send(path));
    queue = answer.catch(() => {}).then(() => wait(GAP_MS));
    return answer;
  };
  return async (path) => {
    for (let tries = 1; ; tries++) {
      const { status, body } = await next(path);
      if (status === 200) return JSON.parse(body);
      if (status !== 503 && status !== 429) throw new Error(`MusicBrainz answered with an error (${status}).`);
      if (tries === TRIES) throw new Error("MusicBrainz is busy right now.");
    }
  };
}
