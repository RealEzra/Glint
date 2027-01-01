import { convertFileSrc } from "@tauri-apps/api/core";
import { invoke } from "@/lib/native";
import type { LocalLyricsText } from "@/lib/lyrics/localLyrics";
import type { ReplayGain } from "@/lib/local/replayGain";
import type { TrackDetails } from "@/lib/local/trackDetails";
import type { LocalTrack } from "@/lib/local/types";
import { readServerPath, type ServerSongId } from "@/lib/server/serverSong";
import {
  type AlbumEntry, type ArtistEntry, type Child, listOf, lyricsText, needsMp3, type PlaylistEntry, readGain, serverLyrics,
  toAlbum, toArtist, toDetails, toPlaylist, toTracks,
} from "@/lib/server/subsonic";

export type ServerProblem = "offline" | "denied" | "missing" | "disconnected" | "other";

/** Its message can be shown as it is. */
export class ServerError extends Error {
  constructor(readonly kind: ServerProblem, message: string) {
    super(message);
  }

  /** The server may answer later, so there's no point in skipping to the next song. */
  get blocksAll(): boolean {
    return this.kind === "offline" || this.kind === "denied" || this.kind === "disconnected";
  }
}

export function toServerError(err: unknown): ServerError {
  if (err instanceof ServerError) return err;
  const { kind, message } = (err ?? {}) as { kind?: ServerProblem; message?: string };
  return new ServerError(kind ?? "other", message ?? String(err));
}

/** After a failure, covers wait this long before they ask again. Some servers block a computer that keeps failing to sign in. */
const PAUSE_MS = 20_000;
let coversPausedUntil = 0;

async function call<T>(command: string, args: Record<string, unknown>): Promise<T> {
  try {
    const answer = await invoke<T>(command, args);
    coversPausedUntil = 0;
    return answer;
  } catch (err) {
    const error = toServerError(err);
    if (error.blocksAll) coversPausedUntil = Date.now() + PAUSE_MS;
    throw error;
  }
}

/** Covers asked for right after connecting shouldn't wait. */
export const resumeCovers = () => void (coversPausedUntil = 0);

type Params = Record<string, string | number | boolean>;

const ask = <T>(server: string, method: string, params: Params = {}) =>
  call<T>("ask_music_server", { server, method, params: Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) });

// ---- Lists ----

export const SONG_PAGE = 200;
export const ALBUM_PAGE = 100;

export type ServerAlbumSort = "title" | "artist" | "added" | "year";

const ALBUM_LISTS: Record<ServerAlbumSort, Params> = {
  title: { type: "alphabeticalByName" },
  artist: { type: "alphabeticalByArtist" },
  added: { type: "newest" },
  // From high to low, which lists new albums first
  year: { type: "byYear", fromYear: 9999, toYear: 0 },
};

export async function fetchAlbums(server: string, sort: ServerAlbumSort, page: number) {
  const { albumList2 } = await ask<{ albumList2?: { album?: AlbumEntry[] } }>(server, "getAlbumList2", {
    ...ALBUM_LISTS[sort], size: ALBUM_PAGE, offset: page * ALBUM_PAGE,
  });
  const albums = listOf(albumList2?.album);
  return { items: albums.map((a) => toAlbum(a, server)), more: albums.length >= ALBUM_PAGE };
}

interface SearchAnswer {
  searchResult3?: { song?: Child[]; album?: AlbumEntry[]; artist?: ArtistEntry[] };
}

/** Songs that match, or all of them without a search. Older servers only answer searches. */
export async function fetchSongs(server: string, query: string, page: number) {
  const { searchResult3 } = await ask<SearchAnswer>(server, "search3", {
    query, songCount: SONG_PAGE, songOffset: page * SONG_PAGE, albumCount: 0, artistCount: 0,
  });
  const songs = listOf(searchResult3?.song);
  return { items: toTracks(songs, server), more: songs.length >= SONG_PAGE };
}

export async function fetchMatches(server: string, query: string) {
  const { searchResult3 } = await ask<SearchAnswer>(server, "search3", { query, songCount: 0, albumCount: 24, artistCount: 12 });
  return {
    albums: listOf(searchResult3?.album).map((a) => toAlbum(a, server)),
    artists: listOf(searchResult3?.artist).map((a) => toArtist(a, server)),
  };
}

export async function fetchRandomSongs(server: string) {
  const { randomSongs } = await ask<{ randomSongs?: { song?: Child[] } }>(server, "getRandomSongs", { size: 200 });
  return toTracks(randomSongs?.song, server);
}

export async function fetchArtists(server: string) {
  const { artists } = await ask<{ artists?: { index?: { artist?: ArtistEntry[] }[] } }>(server, "getArtists");
  return listOf(artists?.index).flatMap((i) => listOf(i.artist)).map((a) => toArtist(a, server));
}

export async function fetchArtist(server: string, id: string) {
  const { artist } = await ask<{ artist: ArtistEntry }>(server, "getArtist", { id });
  return { artist: toArtist(artist, server), albums: listOf(artist.album).map((a) => toAlbum(a, server)).sort((a, b) => b.year - a.year) };
}

/** All songs of an artist, album by album. A few at a time, since home servers can be small. */
export async function fetchSongsOfAlbums(server: string, albums: { id: string }[]): Promise<LocalTrack[]> {
  const found: LocalTrack[][] = [];
  let next = 0;
  const work = async () => {
    for (let i = next++; i < albums.length; i = next++) found[i] = (await fetchAlbum(server, albums[i].id)).tracks;
  };
  await Promise.all([work(), work(), work()]);
  return found.flat();
}

export async function fetchAlbum(server: string, id: string) {
  const { album } = await ask<{ album: AlbumEntry }>(server, "getAlbum", { id });
  return { album: toAlbum(album, server), tracks: toTracks(album.song, server) };
}

export async function fetchPlaylists(server: string) {
  const { playlists } = await ask<{ playlists?: { playlist?: PlaylistEntry[] } }>(server, "getPlaylists");
  return listOf(playlists?.playlist).map((p) => toPlaylist(p, server));
}

export async function fetchPlaylist(server: string, id: string) {
  const { playlist } = await ask<{ playlist: PlaylistEntry }>(server, "getPlaylist", { id });
  return { playlist: toPlaylist(playlist, server), tracks: toTracks(playlist.entry, server) };
}

// ---- One song ----

const fetchSong = async ({ server, id }: ServerSongId) => (await ask<{ song?: Child }>(server, "getSong", { id })).song;

/** A data URL. Throws when the server can't be asked, and is null when it has no cover. */
export async function fetchServerCover(track: LocalTrack): Promise<string | null> {
  const song = readServerPath(track.path);
  if (!song) return null;
  if (Date.now() < coversPausedUntil) throw new ServerError("offline", "The server didn't answer a moment ago.");
  return call<string | null>("get_server_cover", { server: song.server, id: track.onServer?.coverId ?? song.id });
}

const songUrl = ({ server, id }: ServerSongId, mp3: boolean) =>
  `${convertFileSrc("song", "glint-music")}?${new URLSearchParams({ server, id, ...(mp3 && { as: "mp3" }) })}`;

export interface PlayableSong {
  url: string;
  /** Converted by the server, in case the song itself doesn't play. */
  mp3Url: string | null;
  gain: ReplayGain | null;
}

/** Asks for a song just before it plays. Throws a ServerError when that makes no sense right now. */
export async function prepareServerSong(song: ServerSongId, canPlay: (type: string) => boolean): Promise<PlayableSong> {
  const mp3Url = songUrl(song, true);
  let found: Child | undefined;
  try {
    found = await fetchSong(song);
  } catch (err) {
    const error = toServerError(err);
    if (error.kind !== "other") throw error;
    // Some servers can play songs that they don't describe
  }
  return needsMp3(found?.suffix, canPlay)
    ? { url: mp3Url, mp3Url: null, gain: readGain(found) }
    : { url: songUrl(song, false), mp3Url, gain: readGain(found) };
}

export async function readServerDetails(song: ServerSongId): Promise<TrackDetails> {
  const found = await fetchSong(song);
  if (!found) throw new ServerError("missing", "The server doesn't have this song anymore.");
  return toDetails(found);
}

/** Synced lyrics when the server has them, or else plain ones that go with the title. */
export async function readServerLyrics(song: ServerSongId): Promise<LocalLyricsText> {
  try {
    const { lyricsList } = await ask<{ lyricsList?: { structuredLyrics?: [] } }>(song.server, "getLyricsBySongId", { id: song.id });
    return serverLyrics(lyricsText(listOf(lyricsList?.structuredLyrics)));
  } catch (err) {
    if (toServerError(err).kind !== "other") throw err;
  }
  const found = await fetchSong(song);
  if (!found?.title) return serverLyrics(null);
  const { lyrics } = await ask<{ lyrics?: { value?: string } }>(song.server, "getLyrics", { artist: found.artist ?? "", title: found.title });
  return serverLyrics(lyrics?.value);
}

/** Tells the server about a play that's over. */
export const reportPlay = ({ server, id }: ServerSongId, startedAt: number) =>
  ask(server, "scrobble", { id, time: startedAt, submission: true });
