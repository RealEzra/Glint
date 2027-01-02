// What the phone web player and the main window say to each other. src-tauri/src/remote.rs checks the requests.

import type { KaraokeAction } from "@/lib/karaoke/night";
import type { QuizAction } from "@/lib/quiz/party";

export type RemoteList = "songs" | "albums" | "artists" | "playlists";

/** The songs of a list, or of one album, artist or playlist in it. */
interface Songs {
  list: RemoteList;
  group?: string | null;
  search?: string;
}

export type RemoteRequest =
  | { type: "queue"; offset: number; limit: number }
  | { type: "jump"; id: string; index: number }
  | ({ type: "browse"; offset: number; limit: number } & Songs)
  | ({ type: "play"; id?: string | null; shuffle?: boolean } & Songs)
  | { type: "enqueue"; id: string; next?: boolean }
  | { type: "cover"; id: string }
  /** From the guest page, src-tauri/src/guest.html. The server never takes this one from phones. */
  | { type: "guestAdd"; id: string }
  /** For phones that may approve requests, through /api/host. The server never takes these two from phones either. */
  | { type: "requests" }
  | { type: "answerRequest"; id: string; accept: boolean }
  /** For phones that may play with the effects, also through /api/host. The server says which phone it is. */
  | { type: "effects"; from: string; hands: Hands }
  | { type: "cutPads" }
  /** Guess the song, through /api/quiz. The server says who the player is, so it never takes these two from phones either. */
  | { type: "quiz"; player: string | null; screen: boolean; action: QuizAction | null }
  | { type: "quizCover"; round: number }
  /** Karaoke night, through /api/karaoke in the same way. */
  | { type: "karaoke"; player: string | null; screen: boolean; action: KaraokeAction | null }
  /** From a stream's chat. The server never takes this one from phones. */
  | { type: "stream"; command: StreamCommand; user: string; text: string };

/** Everything a phone's fingers hold right now, so a lost message never leaves something on. */
export interface Hands {
  /** In percent: the filter from -100 to 100, and echo or reverb from 0 to 100. A dial only has the filter, and leaves the other alone. */
  touch: { x: number; y: number | null } | null;
  build: boolean;
  /** Holds a loop of the last beats. Left out by phones, which have no button for it. */
  loop?: boolean;
  /** The pad that was pressed last. `tap` goes up with each press. */
  pad: { pad: number; tap: number; down: boolean } | null;
}

/** What a phone can play with right now. */
export interface PadAnswer {
  /** Only songs that Glint plays itself have effects. */
  works: boolean;
  /** What moving up on the pad does. */
  up: "echo" | "reverb";
  /** How long a build-up takes to the top. */
  buildMs: number;
  cutting: boolean;
  /** Null until they're cut. One digit for each bar of the picture. */
  pads: { bars: string; says: string }[] | null;
  problem: string;
}

export type StreamCommand = "song" | "previous" | "next" | "request" | "requests" | "remove" | "skip";

export interface RemoteSong {
  /** Made up for this session. Never the file. */
  id: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  cover: string | null;
}

export interface RemoteGroup {
  id: string;
  name: string;
  detail: string;
  songs: number;
  cover: string | null;
}

export interface RemotePage<T> {
  /** Everything there is, not only this page. */
  total: number;
  items: T[];
}

export interface RemoteQueue extends RemotePage<RemoteSong> {
  /** False while another app plays, which doesn't share its queue. */
  known: boolean;
}

export interface RemoteBrowse extends RemotePage<RemoteSong | RemoteGroup> {
  /** The computer is still reading its library. */
  loading: boolean;
}

/** The largest page the server lets through. */
export const PAGE_SIZE = 60;

export const isGroup = (item: RemoteSong | RemoteGroup): item is RemoteGroup => "songs" in item;
