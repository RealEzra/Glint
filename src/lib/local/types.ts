import type { LocalRepeat } from "@/lib/local/localQueue";
import type { SoundSettings } from "@/lib/local/sound";

export interface LocalTrack {
  /** Identifies the song in the library, queue and playlists. */
  path: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  albumArtist?: string;
  genre?: string;
  year?: number;
  discNumber?: number;
  trackNumber?: number;
  /** Seconds since 1970. */
  addedAt?: number;
  /** The file's folder can't be reached right now. */
  missing?: boolean;
  /** Android's media database ID. */
  mediaId?: number;
}

export interface LocalPlayerState {
  current: LocalTrack | null;
  upcoming: LocalTrack[];
  history: LocalTrack[];
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  volume: number;
  speed: number;
  shuffle: boolean;
  repeat: LocalRepeat;
}

export interface PlayOptions {
  /** Which track to begin with. The first one when left out, or any when shuffling. */
  startIndex?: number;
  /** Turns shuffle on or off first. Unchanged when left out. */
  shuffle?: boolean;
}

/** Plays local files: an audio element on desktop, a media service on Android. */
export interface LocalPlayerApi {
  state(): LocalPlayerState;
  play(tracks: LocalTrack[], options?: PlayOptions): void;
  append(tracks: LocalTrack[]): void;
  playNext(tracks: LocalTrack[]): void;
  stop(): void;
  toggle(): void;
  next(): void;
  previous(): void;
  jumpTo(index: number): void;
  removeAt(index: number): void;
  move(from: number, to: number): void;
  seek(positionMs: number): void;
  setVolume(percent: number): void;
  setSound(sound: SoundSettings): void;
  toggleShuffle(): void;
  setRepeat(mode: LocalRepeat): void;
}
