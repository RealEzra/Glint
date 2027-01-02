/** Glint's player, as a Jam uses it. */
import { fetchSongs } from "@/lib/server/request";
import type { LocalTrack } from "@/lib/local/types";
import { canPlayLocal } from "@/lib/runtime";
import { useLibraryStore } from "@/store/libraryStore";
import { type CompanionTrack, normalizeSpotifyTrackUri, shareJam, usePlayerStore } from "@/store/playerStore";
import { readServerPath } from "@/lib/server/serverSong";
import { useServerStore } from "@/store/serverStore";
import type { CopySource, JamPlayer } from "./follow";
import { findCopy, isSameSong, songTitle } from "./match";
import { type JamSong, publicCover, spotifyId } from "./protocol";

export interface OwnCopy {
  source: CopySource;
  /** For the library and music servers. */
  track?: LocalTrack;
  /** For Spotify. */
  uri?: string;
  song: JamSong;
}

/** Where a song that Glint plays by itself is from. */
function sourceOf({ path }: LocalTrack): CopySource {
  const on = readServerPath(path)?.server;
  if (!on) return "library";
  const { server, guest } = useServerStore.getState();
  return on === guest?.key && on !== server?.key ? "guest" : "server";
}

const knownArtist = (artist: string) => (/^unknown artist$/i.test(artist.trim()) ? "" : artist);

/** Only what the others may know: no paths, no pictures from files. */
export function toShared(track: Pick<CompanionTrack, "title" | "artist" | "album" | "durationMs"> & Partial<CompanionTrack>): JamSong {
  const { title, artist, album, durationMs, uri, coverUrl } = track;
  const spotify = spotifyId(uri && normalizeSpotifyTrackUri(uri)?.split(":")[2]);
  const cover = publicCover(coverUrl);
  return { title, artist: knownArtist(artist), album, durationMs: Math.round(durationMs), ...(spotify && { spotify }), ...(cover && { cover }) };
}

/** The controls that a Jam takes over while it's on. */
type Controls = Pick<
  ReturnType<typeof usePlayerStore.getState>,
  "togglePlay" | "nextTrack" | "previousTrack" | "seek" | "queueLocalTracks" | "playLocalTracks" | "stopLocal" | "playTrackUri" | "openLocalPaths"
>;

/** Each one answers whether the player should do it by itself, as without a Jam. */
export interface JamControls {
  togglePlay(): boolean;
  next(): boolean;
  previous(): boolean;
  seek(positionMs: number): boolean;
  add(tracks: LocalTrack[]): void;
  /** Files and folders from this computer. Returns why it didn't work, or null. */
  open(paths: string[]): Promise<string | null>;
}

export class GlintPlayer implements JamPlayer<OwnCopy> {
  private readonly own: Controls;
  /** The Jam itself uses the player right now, so play and pause do what they always did. The rest is only ever pressed by someone. */
  private acting = 0;
  /** What this person opened for the Jam, which may not be in their library. */
  private opened: LocalTrack[] = [];

  constructor(controls: JamControls) {
    const { togglePlay, nextTrack, previousTrack, seek, queueLocalTracks, playLocalTracks, stopLocal, playTrackUri, openLocalPaths } = usePlayerStore.getState();
    this.own = { togglePlay, nextTrack, previousTrack, seek, queueLocalTracks, playLocalTracks, stopLocal, playTrackUri, openLocalPaths };
    // An earlier queue would push the Jam's song aside
    usePlayerStore.getState().forgetLastQueues();
    // Every button, shortcut and the mini widget goes through these
    usePlayerStore.setState({
      togglePlay: async () => {
        if (this.acting > 0 || controls.togglePlay()) return this.act(togglePlay);
      },
      nextTrack: async () => {
        if (controls.next()) return nextTrack();
      },
      previousTrack: async () => {
        if (controls.previous()) return previousTrack();
      },
      seek: async (positionMs) => {
        if (controls.seek(positionMs)) return seek(positionMs);
      },
      queueLocalTracks: async (tracks) => {
        controls.add(tracks);
        // Whoever asked says nothing then, since the songs aren't in this person's own Up next
        return false;
      },
      playLocalTracks: (tracks, options) => playLocalTracks(tracks, { ...options, undo: false }),
      openLocalPaths: (paths) => controls.open(paths),
    });
    shareJam(true);
  }

  /** Gives the controls back. */
  release() {
    const { togglePlay, nextTrack, previousTrack, seek, queueLocalTracks, playLocalTracks, openLocalPaths } = this.own;
    usePlayerStore.setState({ togglePlay, nextTrack, previousTrack, seek, queueLocalTracks, playLocalTracks, openLocalPaths });
    shareJam(false);
  }

  /** Finds these files too, until the Jam is over. */
  remember(tracks: LocalTrack[]) {
    const now = new Set(tracks.map((t) => t.path));
    this.opened = [...this.opened.filter((t) => !now.has(t.path)), ...tracks];
  }

  private act<T>(work: () => T): T {
    this.acting++;
    try {
      const result = work();
      if (result instanceof Promise) {
        return result.finally(() => this.acting--) as T;
      }
      this.acting--;
      return result;
    } catch (e) {
      this.acting--;
      throw e;
    }
  }

  async find(song: JamSong): Promise<OwnCopy | null> {
    const heard = this.heard(song);
    if (heard && this.look().playing) return heard;
    if (canPlayLocal()) {
      // The very file they added, before another export of it
      let track = findCopy(this.opened, song);
      if (!track) {
        await libraryReady();
        track = findCopy(useLibraryStore.getState().tracks, song);
      }
      if (track) return { source: "library", track, song };
      // Their own first, and then the one a friend shares in this Jam
      const { server, guest } = useServerStore.getState();
      for (const key of new Set([server?.key, guest?.key])) {
        const found = key ? await fetchSongs(key, songTitle(song.title), 0).catch(() => null) : null;
        const onServer = found && findCopy(found.items, song);
        if (onServer) return { source: sourceOf(onServer), track: onServer, song };
      }
    }
    if (song.spotify && usePlayerStore.getState().soloistStatus === "connected") {
      return { source: "spotify", uri: `spotify:track:${song.spotify}`, song };
    }
    return heard;
  }

  heard(song: JamSong): OwnCopy | null {
    const { track, localPlaying, soloistStatus, localActive } = usePlayerStore.getState();
    const local = localPlaying();
    if (local) return isSameSong(local, song) ? { source: sourceOf(local), track: local, song } : null;
    if (!track || !isSameSong({ ...track, artist: knownArtist(track.artist) }, song)) return null;
    return { source: !localActive && soloistStatus === "connected" && track.uri ? "spotify" : "other", uri: track.uri, song };
  }

  async load({ track, uri }: OwnCopy) {
    if (track) {
      await this.act(() => this.own.playLocalTracks([track], { shuffle: false, undo: false }));
      // Or a copy that's a little shorter would start over
      usePlayerStore.getState().setLocalRepeat("off");
    } else if (uri) {
      if (usePlayerStore.getState().localActive) this.act(() => this.own.stopLocal());
      this.own.playTrackUri(uri);
    }
  }

  isOpen({ source, track, uri, song }: OwnCopy): boolean {
    const s = usePlayerStore.getState();
    if (track) return s.localPlaying()?.path === track.path;
    if (s.localActive || !s.track) return false;
    // Spotify sometimes plays the same recording under another ID
    return (source === "spotify" && s.track.uri === uri) || isSameSong({ ...s.track, artist: knownArtist(s.track.artist) }, song);
  }

  look() {
    const { isPlaying, progressMs, progressUpdatedAt, speed, track } = usePlayerStore.getState();
    const since = isPlaying ? (Date.now() - progressUpdatedAt) * speed : 0;
    return { playing: isPlaying, positionMs: progressMs + since, durationMs: track?.durationMs ?? 0, speed };
  }

  setPlaying(on: boolean) {
    if (usePlayerStore.getState().isPlaying !== on) void this.act(() => this.own.togglePlay());
  }

  seek(positionMs: number) {
    void this.act(() => this.own.seek(positionMs));
  }
}

/** Waits for the saved library, but not for new files. A device without one doesn't wait at all. */
function libraryReady(): Promise<void> {
  const loading = () => ["idle", "loading"].includes(useLibraryStore.getState().status);
  if (!loading()) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      stop();
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, 5000);
    const stop = useLibraryStore.subscribe(() => !loading() && done());
  });
}
