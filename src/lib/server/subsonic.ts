import type { LocalLyricsText } from "@/lib/lyrics/localLyrics";
import type { TrackDetails } from "@/lib/local/trackDetails";
import type { LocalTrack } from "@/lib/local/types";
import type { ReplayGain } from "@/lib/local/replayGain";
import { serverPath } from "@/lib/server/serverSong";

// What Subsonic servers answer. Glint only relies on IDs and names, since servers leave out a lot.

type Id = string | number;

export interface Child {
  id: Id;
  title?: string;
  artist?: string;
  displayArtist?: string;
  album?: string;
  albumId?: Id;
  artistId?: Id;
  displayAlbumArtist?: string;
  genre?: string;
  year?: number;
  track?: number;
  discNumber?: number;
  /** In seconds. */
  duration?: number;
  coverArt?: Id;
  created?: string;
  suffix?: string;
  size?: number;
  bitRate?: number;
  bitDepth?: number;
  samplingRate?: number;
  channelCount?: number;
  bpm?: number;
  isrc?: string[];
  musicBrainzId?: string;
  /** From OpenSubsonic servers. `subRole` is the instrument of a performer. */
  contributors?: { role?: string; subRole?: string; artist?: { name?: string } }[];
  isDir?: boolean;
  isVideo?: boolean;
  replayGain?: { trackGain?: number; albumGain?: number };
}

export interface AlbumEntry {
  id: Id;
  name?: string;
  artist?: string;
  displayArtist?: string;
  artistId?: Id;
  year?: number;
  songCount?: number;
  coverArt?: Id;
  song?: Child[];
}

export interface ArtistEntry {
  id: Id;
  name?: string;
  albumCount?: number;
  coverArt?: Id;
  album?: AlbumEntry[];
}

export interface PlaylistEntry {
  id: Id;
  name?: string;
  songCount?: number;
  coverArt?: Id;
  entry?: Child[];
}

interface StructuredLyrics {
  synced?: boolean;
  /** Positive shows the words earlier. */
  offset?: number;
  line?: { start?: number; value?: string }[];
}

export interface ServerAlbum {
  id: string;
  name: string;
  artist: string;
  artistId?: string;
  year: number;
  /** Only has what's needed for the cover. */
  cover: LocalTrack;
}

export interface ServerArtist {
  id: string;
  name: string;
  albumCount: number;
  cover: LocalTrack;
}

export interface ServerPlaylist {
  id: string;
  name: string;
  songCount: number;
  cover: LocalTrack;
}

/** Servers can leave out empty lists, and some send a single entry without a list. */
export const listOf = <T>(value: T | T[] | null | undefined): T[] => (Array.isArray(value) ? value : value ? [value] : []);

const idOf = (id: Id | undefined) => (id === undefined || id === "" ? undefined : String(id));
const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined);

const coverTrack = (server: string, id: Id, coverArt: Id | undefined): LocalTrack => ({
  path: serverPath(server, String(id)), title: "", artist: "", album: "", durationMs: 0, onServer: { coverId: idOf(coverArt) },
});

export function toTrack(song: Child, server: string): LocalTrack {
  const added = Date.parse(song.created ?? "");
  return {
    path: serverPath(server, String(song.id)),
    title: song.title || "Unknown title",
    artist: song.displayArtist || song.artist || "Unknown Artist",
    album: song.album ?? "",
    durationMs: Math.round((number(song.duration) ?? 0) * 1000),
    albumArtist: song.displayAlbumArtist || undefined,
    genre: song.genre || undefined,
    year: number(song.year),
    bpm: number(song.bpm),
    discNumber: number(song.discNumber),
    trackNumber: number(song.track),
    addedAt: Number.isFinite(added) ? Math.floor(added / 1000) : undefined,
    onServer: { albumId: idOf(song.albumId), artistId: idOf(song.artistId), coverId: idOf(song.coverArt) },
  };
}

/** Leaves out folders and videos, which some servers list with the songs. */
export const toTracks = (songs: Child | Child[] | undefined, server: string): LocalTrack[] =>
  listOf(songs).filter((s) => idOf(s.id) && !s.isDir && !s.isVideo).map((s) => toTrack(s, server));

export const toAlbum = (album: AlbumEntry, server: string): ServerAlbum => ({
  id: String(album.id),
  name: album.name || "Unknown album",
  artist: album.displayArtist || album.artist || "Unknown Artist",
  artistId: idOf(album.artistId),
  year: number(album.year) ?? 0,
  cover: coverTrack(server, album.id, album.coverArt),
});

export const toArtist = (artist: ArtistEntry, server: string): ServerArtist => ({
  id: String(artist.id),
  name: artist.name || "Unknown Artist",
  albumCount: number(artist.albumCount) ?? 0,
  cover: coverTrack(server, artist.id, artist.coverArt),
});

export const toPlaylist = (playlist: PlaylistEntry, server: string): ServerPlaylist => ({
  id: String(playlist.id),
  name: playlist.name || "Playlist",
  songCount: number(playlist.songCount) ?? 0,
  cover: coverTrack(server, playlist.id, playlist.coverArt),
});

const db = (value: unknown) => (typeof value === "number" && Math.abs(value) <= 60 ? value : null);

export function readGain(song: Child | undefined): ReplayGain | null {
  const gain = { song: db(song?.replayGain?.trackGain), album: db(song?.replayGain?.albumGain) };
  // Some servers send 0 for songs without a value
  return gain.song || gain.album ? gain : null;
}

const stamp = (ms: number) => {
  const hundredths = Math.max(0, Math.round(ms / 10));
  const two = (n: number) => String(n).padStart(2, "0");
  return `[${two(Math.floor(hundredths / 6000))}:${two(Math.floor(hundredths / 100) % 60)}.${two(hundredths % 100)}]`;
};

/** The server's lyrics as LRC text, with timed ones first. Null when it has none. */
export function lyricsText(found: StructuredLyrics[]): string | null {
  const read = (lyrics: StructuredLyrics) =>
    listOf(lyrics.line)
      .map(({ start, value = "" }) => (lyrics.synced ? `${stamp((start ?? 0) - (lyrics.offset ?? 0))}${value}` : value))
      .join("\n");
  const texts = [...found].sort((a, b) => Number(b.synced === true) - Number(a.synced === true)).map(read);
  return texts.find((text) => text.replace(/\[[\d:.]+\]/g, "").trim()) ?? null;
}

export const serverLyrics = (text: string | null | undefined): LocalLyricsText => ({ file: null, tags: null, server: text?.trim() ? text : null });

/** OpenSubsonic's roles. The artists are left out, since the song already names them. */
const ROLES: Record<string, string> = {
  composer: "Composer", lyricist: "Lyricist", producer: "Producer", performer: "Performer", conductor: "Conductor", director: "Director",
  arranger: "Arranger", remixer: "Remixer", engineer: "Engineer", mixer: "Mix engineer", djmixer: "DJ mix",
};

export function readContributors(song: Child): TrackDetails["credits"] {
  const byRole = new Map<string, Set<string>>();
  for (const { role = "", subRole, artist } of listOf(song.contributors)) {
    const known = ROLES[String(role).toLowerCase()];
    const name = artist?.name?.trim();
    if (!known || !name) continue;
    const label = known === "Performer" && subRole?.trim() ? subRole.trim()[0].toUpperCase() + subRole.trim().slice(1) : known;
    byRole.set(label, (byRole.get(label) ?? new Set()).add(name));
  }
  const order = [...Object.values(ROLES)];
  const place = (role: string) => (order.includes(role) ? order.indexOf(role) : order.indexOf("Performer") + 0.5);
  return [...byRole].sort(([a], [b]) => place(a) - place(b)).map(([role, names]) => ({ role, names: [...names] }));
}

export function toDetails(song: Child): TrackDetails {
  const gain = readGain(song);
  return {
    format: song.suffix?.toUpperCase() ?? "",
    bitrate: number(song.bitRate) ?? null,
    sampleRate: number(song.samplingRate) ?? null,
    bitDepth: number(song.bitDepth) ?? null,
    channels: number(song.channelCount) ?? null,
    size: number(song.size) ?? 0,
    bpm: number(song.bpm) ? String(song.bpm) : null,
    key: null,
    genre: song.genre || null,
    year: number(song.year) ?? null,
    label: null,
    isrc: listOf(song.isrc)[0] ?? null,
    musicBrainzId: song.musicBrainzId || null,
    copyright: null,
    encoder: null,
    replayGain: gain?.song != null ? `${gain.song} dB` : null,
    credits: readContributors(song),
  };
}

/** File endings and what to ask the webview about them. */
const FORMATS: Record<string, string> = {
  mp3: "audio/mpeg", m4a: "audio/mp4", mp4: "audio/mp4", aac: "audio/aac", flac: "audio/flac", wav: "audio/wav",
  ogg: 'audio/ogg; codecs="vorbis"', oga: 'audio/ogg; codecs="vorbis"', opus: 'audio/ogg; codecs="opus"', webm: 'audio/webm; codecs="opus"',
};

/** Whether the server has to convert a song before this webview can play it. */
export function needsMp3(suffix: string | undefined, canPlay: (type: string) => boolean): boolean {
  if (!suffix) return false;
  const type = FORMATS[suffix.toLowerCase()];
  return !type || !canPlay(type);
}
