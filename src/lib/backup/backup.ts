import { compareNumbers } from "@/lib/changelog";
import { type ChosenLyrics, MAX_SONG_OFFSET_MS, type SongLyrics, type SongLyricsMap } from "@/lib/lyrics/songLyrics";
import { readSentences, type Sentence } from "@/lib/lyrics/sentences";
import { type Moment, readMoments } from "@/lib/foryou/moments";
import { type OwnData, readOwnData } from "@/lib/backup/ownData";
import { type Mixtape, readTapes } from "@/lib/tape/mixtape";
import { readRemixes, type Remix } from "@/lib/studio/remix";
import type { ListeningRecord } from "@/lib/history/types";
import { TrackFinder, type Playlist, type PlaylistFile, type TrackRef } from "@/lib/local/playlists";
import { mergeHidden } from "@/lib/local/hiddenCopies";
import { mergeRatings, readRatings } from "@/lib/local/ratings";
import { readRules } from "@/lib/local/smartPlaylists";
import { withoutPrivate } from "@/lib/readPrefs";
import type { PinnedCollection, TrackBookmark, TrackNoteEntry } from "@/store/extrasStore";

/** What a backup holds. Everything in it is checked by `parseBackup` before it's used. */
export interface BackupData {
  settings: Record<string, unknown> | null;
  notes: Record<string, TrackNoteEntry>;
  /** Lyrics and timing set for single songs. */
  songLyrics: SongLyricsMap;
  pinned: PinnedCollection[];
  plays: ListeningRecord[];
  playlists: PlaylistFile;
  /** Favorite parts of songs. Backups from before 0.6 have none. */
  moments?: Moment[];
  remixes?: Remix[];
  /** Made with Play the lyrics. */
  sentences?: Sentence[];
  tapes?: Mixtape[];
  /** Best results, streaks and the like. Backups from 0.9 and older have none. */
  own?: OwnData;
}

export interface Backup extends BackupData {
  createdAt: number;
}

/** Raise this only when older versions of Glint would misread the file. */
const FORMAT = 1;

export const createBackup = (data: BackupData, appVersion: string, now = Date.now()): string => [...backupParts(data, appVersion, now)].join("");

/** A list or object as JSON, a few at a time and without its brackets. */
function* jsonParts<T>(items: T[], size: number, toJson: (some: T[]) => string): Generator<string> {
  for (let i = 0; i < items.length; i += size) yield (i > 0 ? "," : "") + toJson(items.slice(i, i + size)).slice(1, -1);
}

/** The same file in small parts, because years of plays would hold up the app when they're turned into text at once. */
export function* backupParts(data: BackupData, appVersion: string, now: number): Generator<string> {
  const { plays, ...others } = data;
  const settings = data.settings && withoutPrivate(data.settings);
  yield `${JSON.stringify({ app: "glint", format: FORMAT, appVersion, createdAt: now, ...others, settings }).slice(0, -1)},"plays":[`;
  const covers = new Map<string, string>();
  yield* jsonParts(plays, 500, (some) =>
    JSON.stringify(
      some.map(({ albumArt, ...play }) => {
        if (albumArt) covers.set(play.trackId, albumArt);
        return play;
      })
    )
  );
  yield '],"covers":{';
  yield* jsonParts([...covers], 50, (some) => JSON.stringify(Object.fromEntries(some)));
  yield "}}";
}

type Loose = Record<string, unknown>;

const isObject = (v: unknown): v is Loose => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): Loose[] => (Array.isArray(v) ? v.filter(isObject) : []);
const text = (v: unknown) => (typeof v === "string" ? v : "");
/** Playlists are saved by Rust, which only takes whole numbers from 0. */
const whole = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);
const isTime = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;

function readNotes(v: unknown): Record<string, TrackNoteEntry> {
  const entries = isObject(v) ? Object.entries(v) : [];
  return Object.fromEntries(
    entries.flatMap(([trackId, entry]) => {
      if (!isObject(entry)) return [];
      const bookmarks = list(entry.bookmarks)
        .filter((b) => text(b.id))
        .map((b): TrackBookmark => ({ id: text(b.id), timeMs: whole(b.timeMs), label: text(b.label) }));
      const note = text(entry.note);
      return note || bookmarks.length > 0 ? [[trackId, { note, bookmarks }]] : [];
    })
  );
}

function readChosenLyrics(v: unknown): ChosenLyrics | null {
  if (!isObject(v)) return null;
  if (v.source === "none") return { source: "none" };
  const words = text(v.text);
  if (v.source === "own" && words) return { source: "own", text: words };
  if (v.source === "lrclib" && (words || v.instrumental === true)) return { source: "lrclib", id: whole(v.id), text: words, instrumental: v.instrumental === true };
  return null;
}

function readSongLyrics(v: unknown): SongLyricsMap {
  const entries = isObject(v) ? Object.entries(v) : [];
  return Object.fromEntries(
    entries.flatMap(([key, songs]) => {
      const kept = list(songs)
        .map((s): SongLyrics => {
          const offset = typeof s.offsetMs === "number" && Number.isFinite(s.offsetMs) ? Math.round(s.offsetMs) : 0;
          return { durationMs: whole(s.durationMs), offsetMs: Math.max(-MAX_SONG_OFFSET_MS, Math.min(MAX_SONG_OFFSET_MS, offset)), lyrics: readChosenLyrics(s.lyrics) };
        })
        .filter((s) => s.offsetMs !== 0 || s.lyrics);
      return kept.length > 0 ? [[key, kept]] : [];
    })
  );
}

const KINDS = ["playlist", "album", "artist", "track"] as const;

function readPinned(v: unknown): PinnedCollection[] {
  return list(v).flatMap((p) => {
    const kind = KINDS.find((k) => k === p.kind);
    const uri = text(p.uri);
    const spotifyUrl = text(p.spotifyUrl);
    if (!kind || !uri.startsWith("spotify:") || !spotifyUrl.startsWith("https://open.spotify.com/")) return [];
    return [{ uri, kind, spotifyUrl, title: text(p.title), coverUrl: text(p.coverUrl) || null, addedAt: whole(p.addedAt) }];
  });
}

/** Covers are shown as they are, so only pictures and secure addresses get through. */
const readCover = (v: unknown) => (/^(https:\/\/|data:image\/)/i.test(text(v)) ? text(v) : undefined);

/** What newer plays also say about the song. Left out when it's missing or makes no sense. */
function readSongDetails(p: Loose): Partial<ListeningRecord> {
  const details: Partial<ListeningRecord> = {};
  for (const key of ["album", "albumArtist", "source", "genre", "key", "format"] as const) {
    const value = text(p[key]).trim();
    if (value) details[key] = value;
  }
  if (isTime(p.year) && p.year >= 1900 && p.year <= 2100) details.year = Math.round(p.year);
  if (isTime(p.bpm)) details.bpm = p.bpm;
  if (isTime(p.importId)) details.importId = p.importId;
  return details;
}

function readPlays(v: unknown, covers: unknown): ListeningRecord[] {
  const art = isObject(covers) ? new Map(Object.entries(covers)) : new Map<string, unknown>();
  return list(v)
    .filter((p) => isTime(p.playedAt) && text(p.trackId) && text(p.name))
    .map((p) => ({
      trackId: text(p.trackId),
      name: text(p.name),
      artist: text(p.artist),
      ...readSongDetails(p),
      durationMs: whole(p.durationMs),
      ...(typeof p.listenedMs === "number" ? { listenedMs: whole(p.listenedMs) } : {}),
      playedAt: p.playedAt as number,
      albumArt: readCover(art.get(text(p.trackId))),
    }));
}

const readRef = (t: Loose): TrackRef => ({ path: text(t.path), title: text(t.title), artist: text(t.artist), album: text(t.album), durationMs: whole(t.durationMs) });
const readRefs = (v: unknown): TrackRef[] =>
  list(v)
    .filter((t) => text(t.path))
    .map(readRef);

function readPlaylists(v: unknown): PlaylistFile {
  const file = isObject(v) ? v : {};
  return {
    favorites: readRefs(file.favorites),
    playlists: list(file.playlists)
      .filter((p) => text(p.id))
      .map((p): Playlist => {
        const rules = readRules(p.rules);
        return { id: text(p.id), name: text(p.name) || "Playlist", createdAt: whole(p.createdAt), tracks: readRefs(p.tracks), ...(rules && { rules }) };
      }),
    ...(file.ratings !== undefined && { ratings: readRatings(list(file.ratings).filter((r) => text(r.path)).map((r) => ({ ...readRef(r), stars: r.stars }))) }),
    ...(file.hidden !== undefined && { hidden: readRefs(file.hidden) }),
  };
}

/** Reads a backup file, or throws an error that can be shown as it is. */
export function parseBackup(raw: string, appVersion: string): Backup {
  let file: unknown;
  try {
    file = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("This file is damaged or isn't a Glint backup.");
  }
  if (!isObject(file) || file.app !== "glint" || typeof file.format !== "number") throw new Error("This file isn't a Glint backup.");
  const from = text(file.appVersion);
  // A newer version can have choices that this one doesn't know how to show
  if (file.format > FORMAT || (/^\d+\.\d+\.\d+/.test(from) && compareNumbers(from, appVersion) > 0)) {
    throw new Error("This backup is from a newer version of Glint. Update Glint, then try again.");
  }
  return {
    createdAt: whole(file.createdAt),
    settings: isObject(file.settings) ? withoutPrivate(file.settings) : null,
    notes: readNotes(file.notes),
    songLyrics: readSongLyrics(file.songLyrics),
    pinned: readPinned(file.pinned),
    plays: readPlays(file.plays, file.covers),
    playlists: readPlaylists(file.playlists),
    ...(file.moments !== undefined && { moments: readMoments(file.moments) }),
    ...(file.remixes !== undefined && { remixes: readRemixes(file.remixes) }),
    ...(file.sentences !== undefined && { sentences: readSentences(file.sentences) }),
    ...(file.tapes !== undefined && { tapes: readTapes(file.tapes) }),
    ...(file.own !== undefined && { own: readOwnData(file.own) }),
  };
}

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** What's in a backup besides settings, such as "3 playlists" and "120 plays". */
export function backupContents({ notes, songLyrics, pinned, plays, playlists, moments = [], remixes = [], sentences = [], tapes = [], own }: BackupData): string[] {
  const parts: [number, string][] = [
    [playlists.playlists.length, "playlist"],
    [playlists.favorites.length, "favorite"],
    [playlists.ratings?.length ?? 0, "song with stars"],
    [playlists.hidden?.length ?? 0, "hidden copy"],
    [Object.keys(notes).length, "song with notes or bookmarks"],
    [Object.values(songLyrics).flat().length, "song with changed lyrics"],
    [moments.length, "saved moment"],
    [remixes.length, "remix"],
    [sentences.length, "sentence"],
    [tapes.length, "mixtape"],
    [pinned.length, "pinned Spotify link"],
    [Object.keys(own?.typing ?? {}).length + Object.keys(own?.caught ?? {}).length + Object.keys(own?.quiz ?? {}).length, "best result"],
    [own?.found.length ?? 0, "found surprise"],
    [plays.length, "play"],
  ];
  return parts
    .filter(([n]) => n > 0)
    .map(([n, name]) => count(n, name, name.startsWith("song ") ? name.replace("song", "songs") : name.endsWith("copy") ? name.replace("copy", "copies") : name.endsWith("x") ? `${name}es` : undefined));
}

// Restoring adds to what's already here and never deletes, so doing it twice changes nothing more.

export function mergeNotes(
  current: Record<string, TrackNoteEntry>,
  saved: Record<string, TrackNoteEntry>
): Record<string, TrackNoteEntry> {
  const merged = { ...current };
  for (const [trackId, theirs] of Object.entries(saved)) {
    const ours = current[trackId] ?? { note: "", bookmarks: [] };
    const ids = new Set(ours.bookmarks.map((b) => b.id));
    merged[trackId] = {
      note: ours.note.includes(theirs.note) ? ours.note : theirs.note.includes(ours.note) ? theirs.note : `${ours.note}\n\n${theirs.note}`,
      bookmarks: [...ours.bookmarks, ...theirs.bookmarks.filter((b) => !ids.has(b.id))].sort((a, b) => a.timeMs - b.timeMs),
    };
  }
  return merged;
}

export function mergePinned(current: PinnedCollection[], saved: PinnedCollection[]): PinnedCollection[] {
  const known = new Set(current.map((p) => p.uri));
  return [...current, ...saved.filter((p) => !known.has(p.uri))];
}

/** The same song can have another path on another device. */
function mergeRefs(current: TrackRef[], saved: TrackRef[]): TrackRef[] {
  const known = new TrackFinder(current);
  const added = saved.filter((ref) => !known.find(ref));
  return added.length > 0 ? [...current, ...added] : current;
}

export function mergePlaylists(current: PlaylistFile, saved: PlaylistFile): PlaylistFile {
  const byId = new Map(saved.playlists.map((p) => [p.id, p]));
  const known = new Set(current.playlists.map((p) => p.id));
  return {
    favorites: mergeRefs(current.favorites, saved.favorites),
    playlists: [
      ...current.playlists.map((p) => {
        const theirs = byId.get(p.id);
        return theirs ? { ...p, tracks: mergeRefs(p.tracks, theirs.tracks) } : p;
      }),
      ...saved.playlists.filter((p) => !known.has(p.id)),
    ],
    ratings: mergeRatings(current.ratings ?? [], saved.ratings ?? []),
    hidden: mergeHidden(current.hidden ?? [], saved.hidden ?? []),
  };
}
