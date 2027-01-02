import type { RemoteBrowse, RemoteGroup, RemoteList, RemoteQueue, RemoteRequest, RemoteSong } from "@/lib/companion/protocol";
import type { ListeningRecord } from "@/lib/history/types";
import { getCachedBpm } from "@/lib/credits/bpmCache";
import { buildAlbums, buildArtists, songMatcher, sortSongs, textMatches } from "@/lib/local/libraryIndex";
import { TrackFinder, type PlaylistFile } from "@/lib/local/playlists";
import { countPlays, countsSince, type SmartRules, smartSongs } from "@/lib/local/smartPlaylists";
import type { LocalTrack, PlayOptions } from "@/lib/local/types";
import { coverOnly, isOnServer } from "@/lib/server/serverSong";

export interface SharedLibraryData extends PlaylistFile {
  tracks: LocalTrack[];
  /** Copies the library leaves out. They can still be in playlists and in the queue. */
  hiddenTracks?: LocalTrack[];
  history: ListeningRecord[];
  loading: boolean;
  /** The key of the connected music server, whose songs can be in playlists. */
  server?: string | null;
}

/** A song up next. For library songs `queueUid` is the path, which stays on this computer. */
export interface QueuedSong {
  id: string;
  queueUid?: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  coverUrl: string | null;
}

type Request<T extends RemoteRequest["type"]> = Extract<RemoteRequest, { type: T }>;
type SongsOf = Pick<Request<"browse">, "list" | "group" | "search">;

interface Group {
  key: string;
  name: string;
  detail: string;
  tracks: LocalTrack[];
}

/** Its message is for the person with the phone. Others could name a file, so those stay here. */
export class NotFound extends Error {}

const FAVORITES = "favorites";
const coverOf = (id: string) => `/api/cover?id=${id}`;
const count = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? "" : "s"}`;

/** Stands in for paths, which other devices never see. IDs from before a restart don't match anything. */
class Ids {
  private readonly session = crypto.randomUUID().slice(0, 8);
  private readonly byKey = new Map<string, string>();
  private readonly byId = new Map<string, string>();

  of(key: string): string {
    let id = this.byKey.get(key);
    if (!id) {
      id = `${this.session}-${this.byKey.size + 1}`;
      this.byKey.set(key, id);
      this.byId.set(id, key);
    }
    return id;
  }

  find(id: string | null | undefined): string | undefined {
    return id ? this.byId.get(id) : undefined;
  }
}

/** Answers what phones ask about the library and the queue. */
export class SharedLibrary {
  private readonly ids = new Ids();
  private data: SharedLibraryData | null = null;
  private memo = new Map<string, unknown>();

  constructor(private readonly read: () => SharedLibraryData) {}

  /** Sorting thousands of songs for every page would be slow, so lists stay until something in them changes. */
  private once<T>(key: string, make: (data: SharedLibraryData) => T): T {
    const next = this.read();
    const last = this.data;
    const same = last && (["tracks", "hiddenTracks", "history", "favorites", "playlists", "server"] as const).every((k) => last[k] === next[k]);
    if (!same) this.memo.clear();
    this.data = next;
    if (!this.memo.has(key)) this.memo.set(key, make(next));
    return this.memo.get(key) as T;
  }

  /** Songs in folders that can't be reached right now can't be played, so they're left out. */
  private tracks = () => this.once("tracks", ({ tracks }) => sortSongs(tracks.filter((t) => !t.missing), "title"));
  private byPath = () => this.once("paths", ({ tracks, hiddenTracks = [] }) => new Map([...tracks, ...hiddenTracks].map((t) => [t.path, t])));

  private groups(list: RemoteList): Group[] {
    const tracks = this.tracks();
    return this.once(`groups:${list}`, (data) => {
      if (list === "albums") {
        return buildAlbums(tracks).map((a) => ({ key: a.key, name: a.title, detail: [a.artist, a.year || ""].filter(Boolean).join(" · "), tracks: a.tracks }));
      }
      if (list === "artists") {
        return buildArtists(tracks).map((a) => ({ key: a.key, name: a.name, detail: count(a.tracks.length, "song"), tracks: a.tracks }));
      }
      return list === "playlists" ? this.playlists(data, tracks) : [];
    });
  }

  private playlists({ hiddenTracks = [], history, favorites, playlists, server }: SharedLibraryData, tracks: LocalTrack[]): Group[] {
    const finder = new TrackFinder([...tracks, ...hiddenTracks.filter((t) => !t.missing)], server);
    const found = (refs: PlaylistFile["favorites"]) => finder.resolve(refs).flatMap(({ track }) => track ?? []);
    const liked = found(favorites);
    const likedPaths = new Set(liked.map((t) => t.path));
    const now = Date.now();
    const bpmLookup = (track: LocalTrack) => getCachedBpm(track.title, track.artist)?.bpm;
    const smart = (rules: SmartRules) =>
      smartSongs(rules, { tracks, counts: countPlays(history, finder, countsSince(rules, now)), isFavorite: (path) => likedPaths.has(path), now, bpmLookup });
    return [
      { key: FAVORITES, name: "Favorites", tracks: liked },
      ...playlists.map((p) => ({ key: `playlist:${p.id}`, name: p.name, tracks: p.rules ? smart(p.rules) : found(p.tracks) })),
    ].map((p) => ({ ...p, detail: count(p.tracks.length, "song") }));
  }

  private songs({ list, group, search }: SongsOf): LocalTrack[] {
    let tracks = this.tracks();
    if (group) {
      const key = this.ids.find(group);
      const found = this.groups(list).find((g) => `${list}:${g.key}` === key);
      if (!found) throw new NotFound("This isn't in the library anymore.");
      tracks = found.tracks;
    }
    return search?.trim() ? tracks.filter(songMatcher(search)) : tracks;
  }

  private toSong = (t: LocalTrack): RemoteSong => {
    const id = this.ids.of(`song:${t.path}`);
    return { id, title: t.title, artist: t.artist, album: t.album, durationMs: t.durationMs, cover: coverOf(id) };
  };

  browse(request: Request<"browse">): RemoteBrowse {
    const { list, group, search, offset, limit } = request;
    const { loading } = this.read();
    const page = <T>(all: T[]) => all.slice(offset, offset + limit);
    if (group || list === "songs") {
      const songs = this.songs(request);
      return { total: songs.length, items: page(songs).map(this.toSong), loading };
    }
    const groups = this.groups(list).filter((g) => !search?.trim() || textMatches(search.trim(), g.name, list === "albums" ? g.detail : ""));
    const items = page(groups).map(({ key, name, detail, tracks }): RemoteGroup => {
      const id = this.ids.of(`${list}:${key}`);
      return { id, name, detail, songs: tracks.length, cover: tracks[0] ? this.toSong(tracks[0]).cover : null };
    });
    return { total: groups.length, items, loading };
  }

  /** Every song that can be played right now, for song requests from chat. */
  playable(): { tracks: LocalTrack[]; loading: boolean } {
    return { tracks: this.tracks(), loading: this.read().loading };
  }

  /** What to play for a request. */
  play(request: Request<"play">): { tracks: LocalTrack[]; options: PlayOptions } {
    const tracks = this.songs(request);
    if (tracks.length === 0) throw new NotFound("There's nothing to play here.");
    if (!request.id) return { tracks, options: { shuffle: request.shuffle ?? false } };
    const key = this.ids.find(request.id);
    const startIndex = tracks.findIndex((t) => `song:${t.path}` === key);
    if (startIndex < 0) throw new NotFound("This song isn't in the library anymore.");
    return { tracks, options: { startIndex } };
  }

  /** The library song with this ID, if it can be played. */
  song(id: string): { track: LocalTrack; cover: string } {
    const key = this.ids.find(id);
    if (!key?.startsWith("song:")) throw new NotFound("This song isn't in the library anymore.");
    const track = this.byPath().get(key.slice("song:".length));
    if (!track || track.missing) throw new NotFound("This song isn't in the library anymore.");
    return { track, cover: coverOf(id) };
  }

  /** The library song to add to the queue. */
  enqueue({ id, next }: Request<"enqueue">): { track: LocalTrack; where: "next" | "end" } {
    return { track: this.song(id).track, where: next ? "next" : "end" };
  }

  private queueId = (song: QueuedSong) => this.ids.of(`song:${song.queueUid ?? song.id}`);

  queue(songs: QueuedSong[], known: boolean, { offset, limit }: Request<"queue">): RemoteQueue {
    const items = songs.slice(offset, offset + limit).map((song): RemoteSong => {
      const id = this.queueId(song);
      // Spotify's covers are online. Others are pictures from files.
      const cover = song.coverUrl?.startsWith("https://") ? song.coverUrl : coverOf(id);
      return { id, title: song.title, artist: song.artist, album: song.album, durationMs: song.durationMs, cover };
    });
    return { total: songs.length, items, known };
  }

  /** Where a song is in the queue now. It may have moved since the phone last looked. */
  findQueued(songs: QueuedSong[], { id, index }: Request<"jump">): number {
    const places = songs.flatMap((song, i) => (this.queueId(song) === id ? i : []));
    if (places.length === 0) throw new NotFound("This song isn't up next anymore.");
    return places.reduce((best, i) => (Math.abs(i - index) < Math.abs(best - index) ? i : best));
  }

  /** The library song or queued song a cover belongs to. */
  findForCover(id: string, queue: QueuedSong[]): { track?: LocalTrack; url?: string | null } {
    const key = this.ids.find(id);
    if (!key?.startsWith("song:")) return {};
    const path = key.slice("song:".length);
    // Songs on a music server aren't in the library, but their ID is enough
    const track = this.byPath().get(path) ?? (isOnServer(path, this.read().server) ? coverOnly(path) : undefined);
    return { track, url: queue.find((s) => (s.queueUid ?? s.id) === path)?.coverUrl };
  }
}
