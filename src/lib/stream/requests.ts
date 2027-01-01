/** The rules for song requests from chat, and finding the song that someone means. */
import type { ListeningRecord } from "@/lib/history/types";
import { normalizeText } from "@/lib/local/libraryIndex";
import type { LocalTrack } from "@/lib/local/types";

export interface RequestRules {
  on: boolean;
  /** The streamer accepts each request before it's added. */
  approve: boolean;
  /** Songs that one viewer can have waiting. */
  perViewer: number;
  /** Songs waiting from everyone together. */
  most: number;
  /** 0 means any length. */
  maxMinutes: number;
  /** A song can't come back until this many others have played. 0 allows it right away. */
  noRepeat: number;
  /** One song or artist on each line. */
  blocked: string;
}

export const DEFAULT_RULES: RequestRules = { on: false, approve: false, perViewer: 2, most: 20, maxMinutes: 8, noRepeat: 10, blocked: "" };

export const RULE_RANGES = { perViewer: [1, 10], most: [1, 50], maxMinutes: [0, 30], noRepeat: [0, 50] } as const;

/** The server also limits how many songs each guest can add. */
const GUEST_RULES: RequestRules = { ...DEFAULT_RULES, maxMinutes: 0, noRepeat: 0, most: RULE_RANGES.most[1] };
/** Stands in for a name, which guests don't have. Chat names can't have a space in most places, so nobody else is this one. */
export const GUEST = "Party guest";

export function readRules(saved: unknown): RequestRules {
  const from = (saved ?? {}) as Partial<Record<keyof RequestRules, unknown>>;
  const number = (key: keyof typeof RULE_RANGES) => {
    const [min, max] = RULE_RANGES[key];
    const value = from[key];
    return typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : DEFAULT_RULES[key];
  };
  return {
    on: from.on === true,
    approve: from.approve === true,
    perViewer: number("perViewer"),
    most: number("most"),
    maxMinutes: number("maxMinutes"),
    noRepeat: number("noRepeat"),
    blocked: typeof from.blocked === "string" ? from.blocked : "",
  };
}

export interface SongRequest {
  id: string;
  user: string;
  track: LocalTrack;
  state: "asking" | "waiting" | "playing";
  /** The very entry in Up next, since the same song can be there twice. */
  queued?: LocalTrack;
}

/** Only letters and numbers, so "dont stop" finds "Don't Stop". */
const loose = (text: string) =>
  normalizeText(text).replace(/['`]/g, "").replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();

export const songKey = (title: string, artist: string) => `${title.toLowerCase().trim()}::${artist.toLowerCase().trim()}`;

export interface ShownRequest {
  user: string;
  title: string;
  artist: string;
}

/** The requests as overlays and TVs get them. */
export interface ShownRequests {
  playing: ShownRequest | null;
  waiting: ShownRequest[];
}

export function shownRequests(requests: SongRequest[]): ShownRequests & { total: number } {
  const shown = ({ user, track: { title, artist } }: SongRequest) => ({ user, title, artist });
  const playing = requests.find((r) => r.state === "playing");
  const waiting = requests.filter((r) => r.state === "waiting");
  return { playing: playing ? shown(playing) : null, waiting: waiting.slice(0, 10).map(shown), total: waiting.length };
}

/** Who asked for this song. A list that's a moment old can still have the last song as the playing one. */
export function requesterOf({ playing, waiting }: ShownRequests, song: { title: string; artist: string } | null | undefined): string | null {
  if (!song) return null;
  const key = songKey(song.title, song.artist);
  return [playing, ...waiting].find((r) => r && songKey(r.title, r.artist) === key)?.user ?? null;
}

const keyOf = (t: LocalTrack) => songKey(t.title, t.artist);

interface Words {
  title: string;
  artist: string;
  all: string;
}
const known = new WeakMap<LocalTrack, Words>();

function wordsOf(track: LocalTrack): Words {
  let words = known.get(track);
  if (!words) {
    const [title, artist] = [loose(track.title), loose(track.artist)];
    words = { title, artist, all: ` ${title} ${artist} ${loose(track.albumArtist ?? "")}` };
    known.set(track, words);
  }
  return words;
}

/** Latin words match from their start, so "one" isn't found in "phone". Other scripts often don't use spaces. */
const has = (text: string, word: string) => text.includes(/^[a-z0-9]/.test(word) ? ` ${word}` : word);

const FILLER = new Set(["by", "from", "feat", "ft", "the", "a", "play", "song"]);

/** The best match, "title" when only an artist was named, or null. */
export function findSong(tracks: LocalTrack[], text: string): LocalTrack | "title" | null {
  const asked = loose(text);
  const all = asked.split(" ").filter(Boolean);
  if (all.length === 0) return null;
  const some = all.filter((w) => !FILLER.has(w));
  for (const words of [all, ...(some.length > 0 && some.length < all.length ? [some] : [])]) {
    const found = tracks.filter((t) => words.every((w) => has(wordsOf(t).all, w)));
    if (found.length === 0) continue;
    const phrase = words.join(" ");
    const score = (t: LocalTrack) => {
      const { title, artist } = wordsOf(t);
      if (phrase === `${title} ${artist}` || phrase === `${artist} ${title}`) return 5;
      if (phrase === title) return 4;
      if (title.startsWith(phrase)) return 3;
      const inTitle = words.filter((w) => has(` ${title}`, w)).length;
      return inTitle === words.length ? 2 : inTitle > 0 ? 1 : 0;
    };
    // The shorter title is usually the original, not a remix or a live version
    const [best] = found.map((track) => ({ track, score: score(track) }))
      .sort((a, b) => b.score - a.score || a.track.title.length - b.track.title.length);
    return best.score === 0 ? "title" : best.track;
  }
  return null;
}

/** An entry blocks an artist, also as a guest, or a song by its title, with or without the artist. */
export function isBlocked(track: LocalTrack, blocked: string): boolean {
  const { title, artist } = wordsOf(track);
  const artists = ` ${artist} ${loose(track.albumArtist ?? "")} `;
  return blocked.split("\n").map(loose).filter(Boolean).some(
    (entry) => entry === title || entry === `${title} ${artist}` || entry === `${artist} ${title}` || artists.includes(` ${entry} `)
  );
}

export interface RequestContext {
  rules: RequestRules;
  requests: SongRequest[];
  library: { tracks: LocalTrack[]; loading: boolean };
  /** Glint itself plays songs from the library, so there's an Up next to add to. */
  localActive: boolean;
  playing: { title: string; artist: string } | null;
  history: Pick<ListeningRecord, "name" | "artist">[];
}

const sameUser = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const nameSong = ({ title, artist }: { title: string; artist: string }) =>
  artist && artist !== "Unknown Artist" ? `${title} by ${artist}` : title;

/** The song to add, or what to tell the viewer. Never repeats their text, since the streamer's own account posts it. */
export function checkRequest(user: string, text: string, c: RequestContext): { track: LocalTrack } | { say: string } {
  const { rules, requests } = c;
  if (!rules.on) return { say: "Song requests are off right now." };
  if (!user) return { say: "The request link is missing the viewer's name. Copy it from Glint again." };
  if (!c.localActive) return { say: "Song requests only work while the music comes from Glint's library." };
  if (/https?:|spotify:|www\./i.test(text)) return { say: "Links don't work here. Write the name of the song." };
  if (!loose(text)) return { say: "Add the name of a song and its artist." };
  if (c.library.loading) return { say: "The library is still loading. Try again in a moment." };

  const waiting = requests.filter((r) => r.state !== "playing");
  if (waiting.filter((r) => sameUser(r.user, user)).length >= rules.perViewer) {
    return { say: rules.perViewer === 1 ? "You already have a song waiting." : `You already have ${rules.perViewer} songs waiting.` };
  }
  if (waiting.length >= rules.most) return { say: "The request list is full. Try again later." };

  const track = findSong(c.library.tracks, text);
  if (track === null) return { say: "That song isn't in the library." };
  if (track === "title") return { say: "Add the name of the song too." };
  return checkTrack(track, c);
}

/** Guests choose from the library itself. The rules for chat only count for them while chat can request songs too. */
export function checkGuestSong(track: LocalTrack, c: RequestContext): { track: LocalTrack } | { say: string } {
  const rules = c.rules.on ? c.rules : GUEST_RULES;
  if (!c.localActive) return { say: "Songs can only be added while Glint plays music from its own library." };
  if (c.requests.filter((r) => r.state !== "playing").length >= rules.most) return { say: "A lot of songs are waiting already. Try again later." };
  return checkTrack(track, { ...c, rules });
}

function checkTrack(track: LocalTrack, { rules, requests, playing, history }: RequestContext): { track: LocalTrack } | { say: string } {
  const waiting = requests.filter((r) => r.state !== "playing");
  const name = nameSong(track);
  if (isBlocked(track, rules.blocked)) return { say: "That song can't be requested." };
  if (rules.maxMinutes > 0 && track.durationMs > rules.maxMinutes * 60_000) {
    return { say: `${name} is too long. Songs can be up to ${rules.maxMinutes} minutes.` };
  }
  const key = keyOf(track);
  if (waiting.some((r) => keyOf(r.track) === key)) return { say: `${name} was already requested.` };
  if (rules.noRepeat > 0) {
    if (playing && songKey(playing.title, playing.artist) === key) return { say: `${name} is playing right now.` };
    if (history.slice(-rules.noRepeat).some((p) => songKey(p.name, p.artist) === key)) return { say: `${name} played a short while ago.` };
  }
  return { track };
}

/** What a viewer can still take back: their newest song that hasn't started. */
export const lastRequestOf = (requests: SongRequest[], user: string) =>
  user ? [...requests].reverse().find((r) => r.state !== "playing" && sameUser(r.user, user)) : undefined;

/** In the order they'll play. */
export function sayRequests(requests: SongRequest[]): string {
  const waiting = requests.filter((r) => r.state === "waiting");
  if (waiting.length === 0) return "No songs are requested right now.";
  const parts: string[] = [];
  for (const [i, r] of waiting.entries()) {
    const part = `${i + 1}. ${r.track.title} (${r.user})`;
    // The server cuts answers at 200 characters, and this one should end well
    if (parts.length > 0 && [...parts, part].join(", ").length > 165) break;
    parts.push(part);
  }
  const more = waiting.length - parts.length;
  return `Requests: ${parts.join(", ")}${more > 0 ? `, and ${more} more` : ""}`;
}

/**
 * Follows Up next: requests start to play, finish, or were taken out by the streamer.
 * `upNext` begins with the song that plays. Returns the same list when nothing changed.
 */
export function followQueue(requests: SongRequest[], upNext: LocalTrack[]): SongRequest[] {
  const place = new Map(upNext.map((t, i) => [t, i]));
  const next = requests.flatMap((r): SongRequest[] => {
    if (!r.queued) return [r];
    const at = place.get(r.queued);
    if (at === undefined) return [];
    const state = at === 0 ? "playing" : "waiting";
    return [state === r.state ? r : { ...r, state }];
  });
  // Ones that wait for the streamer come last
  next.sort((a, b) => (a.queued ? place.get(a.queued)! : Infinity) - (b.queued ? place.get(b.queued)! : Infinity) || 0);
  return next.length === requests.length && next.every((r, i) => r === requests[i]) ? requests : next;
}

/** New requests go after the ones at the top of Up next and before the rest, or they'd wait behind a whole album. */
export function placeInQueue(requests: SongRequest[], upcoming: LocalTrack[]): number {
  const requested = new Set(requests.map((r) => r.queued));
  const first = upcoming.findIndex((t) => !requested.has(t));
  return first < 0 ? upcoming.length : first;
}
