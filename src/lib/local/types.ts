import type { LocalRepeat } from "@/lib/local/localQueue";
import type { Effects, HoldEffect } from "@/lib/local/effects";
import type { BarDealer } from "@/lib/local/barDealer";
import type { BuildHand } from "@/lib/local/buildHand";
import type { PadBoard } from "@/lib/local/padBoard";
import type { PlayAlong } from "@/lib/local/playAlong";
import type { StepGate } from "@/lib/local/stepGate";
import type { TwoDecks } from "@/lib/local/twoDecks";
import type { WordBoard } from "@/lib/local/wordBoard";
import type { SoundSettings } from "@/lib/local/sound";
import type { SoundRack } from "@/lib/local/soundRack";

export interface LocalTrack {
  /** Identifies the song in the library, queue and playlists. For songs on a music server, it comes from `serverPath`. */
  path: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  albumArtist?: string;
  genre?: string;
  year?: number;
  /** Beats per minute, when known from tags or cached lookup. */
  bpm?: number;
  /** Musical key (e.g. "C#m"), when known from tags or cached lookup. */
  key?: string;
  discNumber?: number;
  trackNumber?: number;
  /** Seconds since 1970. */
  addedAt?: number;
  /** Bytes. Only known for files on a computer. */
  size?: number;
  /** The file's folder can't be reached right now. */
  missing?: boolean;
  /** Android's media database ID. */
  mediaId?: number;
  /** For songs on a music server, whose path isn't a file. See serverSong.ts. Missing on songs from a saved list. */
  onServer?: { albumId?: string; artistId?: string; coverId?: string };
}

/** How many songs `recent` has at most. */
export const RECENT_SHOWN = 6;

export interface LocalPlayerState {
  current: LocalTrack | null;
  upcoming: LocalTrack[];
  history: LocalTrack[];
  /** How many songs at the start of the history nobody heard, because someone picked a later one. */
  unheard: number;
  /** The last few songs that were really played, newest first. */
  recent: LocalTrack[];
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  volume: number;
  speed: number;
  shuffle: boolean;
  repeat: LocalRepeat;
  /** The last change to Up next can be taken back. */
  canUndo: boolean;
}

export interface PlayOptions {
  /** Which track to begin with. The first one when left out, or any when shuffling. */
  startIndex?: number;
  /** Turns shuffle on or off first. Unchanged when left out. */
  shuffle?: boolean;
  /** Whether Undo can bring back the queue from before. It can when left out. */
  undo?: boolean;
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
  /** Empties Up next. The current song plays on. */
  clearUpcoming(): void;
  /** Takes back the last removal, move or clearing of Up next, or brings back the queue that was replaced. */
  undo(): void;
  /** Undo no longer goes back to an earlier queue. */
  forgetLastQueues(): void;
  /** The current song and everything after it. On Android, `state()` only has the first of them. */
  upNext(): LocalTrack[];
  seek(positionMs: number): void;
  setVolume(percent: number): void;
  setSound(sound: SoundSettings): void;
  /** Effects only work on desktop, where Glint's own page plays the music. */
  setEffects?(effects: Effects): void;
  hold?(effect: HoldEffect | null): void;
  /** Someone may turn the song back or build it up soon, so it's read already. */
  readAhead?(expected: boolean): void;
  /** The build-up, and what's known about the song ahead. */
  readonly builds?: BuildHand;
  /** The song's tempo, for effects that follow the beat. */
  setBpm?(bpm: number | null): void;
  soundRack?(): SoundRack | null;
  readonly pads?: PadBoard;
  readonly bars?: BarDealer;
  readonly along?: PlayAlong;
  /** Speed and volume on top of what's set, for as long as someone conducts. 1 and 1 is normal. */
  conduct?(speed: number, level: number): void;
  readonly words?: WordBoard;
  readonly decks?: TwoDecks;
  readonly gate?: StepGate;
  /** Makes the sound go through it now, for meters. The song is opened again for that. */
  openRack?(): void;
  /** Fades to silence for the sleep timer. `onStop` is called when someone pauses or plays before it's over. */
  fadeOut?(ms: number, onStop: () => void): void;
  /** Brings the volume back when the music should go on after all. */
  endFade?(): void;
  /** Part of the volume from 0 to 1, for the alarm. */
  setRise?(level: number): void;
  /** Whether a song makes sound right now. */
  isHeard?(): boolean;
  toggleShuffle(): void;
  setRepeat(mode: LocalRepeat): void;
}
