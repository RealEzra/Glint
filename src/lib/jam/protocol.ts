/**
 * What Glint and the Jam server say to each other. Both use this file, so neither has imports from the app.
 * A song is only described here. Its sound never leaves anyone's computer.
 */
import type { HoldEffect } from "../local/effects";
import { type DuelTheme, isDuelTheme } from "./duel";
import { type EffectsChange, type JamEffects, readEffects, readHold } from "./jamEffects";

export const JAM_VERSION = 1;
export const MAX_MEMBERS = 16;
export const MAX_QUEUE = 100;
export const MAX_QUEUE_EACH = 30;
export const MAX_NAME = 24;
const MAX_TEXT = 200;
/** One message, in characters. */
export const MAX_MESSAGE = 4096;
const MIN_SONG_MS = 5_000;
const MAX_SONG_MS = 6 * 60 * 60_000;

export const REACTIONS = ["🔥", "❤️", "😂", "🎉", "👏", "😭", "🤘", "👀"] as const;
export type Reaction = (typeof REACTIONS)[number];

export interface JamSong {
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  /** The ID in a public Spotify link. */
  spotify?: string;
  /** Only covers from Spotify's own servers, so nobody can make others load a picture from somewhere else. */
  cover?: string;
}

export interface JamEntry extends JamSong {
  id: number;
  /** The member who added it, and the name for when that person is gone. */
  by: number;
  byName: string;
  /** It won a song duel, so it plays before the others. */
  duel?: true;
}

export type HasSong = "looking" | "yes" | "no";

/** What the host lets someone do. The DJ has the effects, a co-host the music and the queue, and a listener adds no songs. */
export const ROLES = ["dj", "cohost", "listener"] as const;
export type JamRole = (typeof ROLES)[number];

export interface JamMember {
  id: number;
  name: string;
  /** False while the connection is lost. */
  here: boolean;
  /** Whether this person has the song that plays now. */
  has: HasSong;
  /** Their Glint knows song duels. */
  duels?: boolean;
  role?: JamRole;
}

export interface JamPlaying {
  song: JamEntry;
  playing: boolean;
  /** Where the song was at `at`, in the server's time. */
  positionMs: number;
  at: number;
  /** How fast the DJ lets it run. 1 when it's missing. */
  rate?: number;
}

export interface JamSettings {
  /** Nobody new can join. */
  locked: boolean;
  /** Only the host adds songs. */
  hostAdds: boolean;
  /** Everyone can pause, skip and move through the song. */
  everyoneControls: boolean;
  /** Each person's next song plays in turn. */
  turns: boolean;
  /** Pass the aux: everyone picks one song at a time, in turn, and the others score it. Jam servers from before 2027 don't send it. */
  aux: boolean;
  /** Everyone can change the effects, not only the DJ. Jam servers from before Jam roles don't send it. */
  everyoneEffects: boolean;
}

export const DEFAULT_SETTINGS: JamSettings = { locked: false, hostAdds: false, everyoneControls: false, turns: false, aux: false, everyoneEffects: false };

export const MOST_STARS = 5;

/** What the others thought of someone's songs. */
export interface JamScore {
  /** The member, and the name for when that person is gone. */
  id: number;
  name: string;
  /** How many of their songs got a score. */
  songs: number;
  /** The average of those songs, from 1 to 5. */
  stars: number;
}

export interface JamAux {
  /** Who scored the song that plays. What they gave stays secret until it's over. */
  scored: number[];
  /** The best first. */
  board: JamScore[];
  last: { title: string; byName: string; stars: number } | null;
}

/** Two people pick a song for the same theme, and the others vote which one plays. */
export interface JamDuel {
  theme: string;
  by: [number, number];
  phase: "picking" | "voting" | "over";
  /** When this phase ends, in the server's time. */
  until: number;
  picked: [boolean, boolean];
  /** Null while they're picked. One can be missing when someone took too long. */
  songs: [JamSong | null, JamSong | null] | null;
  /** Who voted, not for what. */
  voted: number[];
  result: { votes: [number, number]; winners: (0 | 1)[] } | null;
}

/** Everything that everyone in a Jam sees. */
export interface JamState {
  members: JamMember[];
  host: number | null;
  /** In the order it plays. */
  queue: JamEntry[];
  now: JamPlaying | null;
  /** Who voted to skip the song that plays, and how many it takes. */
  votes: number[];
  votesNeeded: number;
  settings: JamSettings;
  /** Null unless the aux is passed around. */
  aux: JamAux | null;
  /** Null when there's none. Jam servers from before song duels don't send it. */
  duel?: JamDuel | null;
  /** Jam servers from before Jam roles don't send it, and then everyone has their own effects. */
  effects?: JamEffects;
}

/** Whose effects everyone hears: who has that role, or whose turn it is, or else the host. */
export function djOf({ members, host, now, settings }: Pick<JamState, "members" | "host" | "now" | "settings">): number | null {
  const chosen = members.find((m) => m.role === "dj" && m.here);
  if (chosen) return chosen.id;
  const turn = settings.turns || settings.aux ? members.find((m) => m.id === now?.song.by && m.here) : undefined;
  return turn?.id ?? host;
}

export type ClientMessage =
  | { type: "join"; version: number; name: string; token?: string; duels?: true }
  | { type: "leave" }
  | { type: "clock"; sent: number }
  | { type: "add"; song: JamSong; positionMs: number }
  | { type: "remove"; id: number }
  | { type: "move"; id: number; to: number }
  | { type: "playNow"; id: number }
  | { type: "playing"; on: boolean }
  | { type: "seek"; positionMs: number }
  /** With the song it's meant for, so two people can't skip two songs at once. Glint up to 0.9.0 doesn't send the ID. */
  | { type: "skip"; id?: number }
  | { type: "vote"; on: boolean; id?: number }
  | { type: "has"; id: number; has: HasSong }
  | { type: "react"; reaction: Reaction }
  | { type: "score"; id: number; stars: number }
  | { type: "duel"; theme: DuelTheme; by: [number, number] }
  | { type: "duelPick"; song: JamSong }
  | { type: "duelVote"; side: 0 | 1 }
  | { type: "duelEnd" }
  | { type: "settings"; change: Partial<JamSettings> }
  | { type: "host"; member: number }
  | { type: "role"; member: number; role: JamRole | null }
  | { type: "effects"; change: EffectsChange }
  /** Null lets go. When the song is somewhere else because of it, that comes along. */
  | { type: "hold"; effect: HoldEffect | null; positionMs?: number }
  | { type: "kick"; member: number }
  | { type: "end" };

/** Why the server didn't do something. */
export type Refusal = "not-allowed" | "queue-full" | "too-many-songs" | "too-fast";

export type ServerMessage =
  | { type: "welcome"; code: string; you: number; token: string; time: number; state: JamState }
  /** Only the parts that changed. */
  | { type: "update"; time: number; state: Partial<JamState> }
  | { type: "clock"; sent: number; time: number }
  | { type: "reaction"; by: number; reaction: Reaction }
  | { type: "refused"; why: Refusal };

/** The server closes the connection with one of these when it's no use to try again. */
export const CLOSED = {
  ended: 4001,
  removed: 4003,
  unknown: 4004,
  full: 4005,
  locked: 4006,
  flood: 4008,
  elsewhere: 4009,
  outdated: 4010,
  invalid: 4011,
} as const;
export type CloseReason = keyof typeof CLOSED;

export const closeReason = (code: number): CloseReason | null =>
  (Object.keys(CLOSED) as CloseReason[]).find((reason) => CLOSED[reason] === code) ?? null;

// ---- Codes ----

/** Without 0, O, 1 and I, which sound or look alike. */
const LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const CODE_LENGTH = 8;
const CODE = new RegExp(`^[${LETTERS}]{${CODE_LENGTH}}$`);

/** 40 random bits, so guessing one is hopeless while the server limits how often anyone can try. */
export function newCode(): string {
  return [...crypto.getRandomValues(new Uint8Array(CODE_LENGTH))].map((byte) => LETTERS[byte & 31]).join("");
}

export const isCode = (text: string) => CODE.test(text);

/** Two halves are easier to read out. */
export const showCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

export const JAM_SITE = "https://glintmedia.app";
export const jamLink = (code: string) => `${JAM_SITE}/jam/${showCode(code)}`;

/** The code in what someone typed or pasted, such as a link or "abcd efgh". Null when there's none. */
export function readCode(typed: string): string | null {
  const inLink = /\/jam\/([^/?#\s]+)/i.exec(typed)?.[1];
  const code = (inLink ?? typed).replace(/[\s\-–—_.]/g, "").toUpperCase();
  return isCode(code) ? code : null;
}

// ---- Checking what others sent ----

/** One line without invisible characters, some of which can turn the text after them around. */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const line = value.slice(0, max * 8).normalize("NFC").replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").replace(/[\p{Cf}\p{Co}\p{Cs}]/gu, "");
  // Many marks on one letter run over the lines above and below
  const calm = line.replace(/(\p{M}{4})\p{M}+/gu, "$1").replace(/\s+/g, " ").trim();
  return [...calm].slice(0, max).join("").trim();
}

export const cleanName = (value: unknown) => cleanText(value, MAX_NAME);

const COVER = /^https:\/\/(i\.scdn\.co|image-cdn-(ak|fa)\.spotifycdn\.com)\/image\/[a-z0-9]{20,64}$/i;
const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;

export const publicCover = (url: unknown): string | undefined => (typeof url === "string" && COVER.test(url) ? url : undefined);
export const spotifyId = (id: unknown): string | undefined => (typeof id === "string" && SPOTIFY_ID.test(id) ? id : undefined);

/** Only what may be shared, or null when it isn't a song. */
export function readSong(value: unknown): JamSong | null {
  if (typeof value !== "object" || value === null) return null;
  const from = value as Record<string, unknown>;
  const title = cleanText(from.title, MAX_TEXT);
  const { durationMs } = from;
  if (!title || typeof durationMs !== "number" || !(durationMs >= MIN_SONG_MS && durationMs <= MAX_SONG_MS)) return null;
  const spotify = spotifyId(from.spotify);
  const cover = publicCover(from.cover);
  return {
    title,
    artist: cleanText(from.artist, MAX_TEXT),
    album: cleanText(from.album, MAX_TEXT),
    durationMs: Math.round(durationMs),
    ...(spotify && { spotify }),
    ...(cover && { cover }),
  };
}

const isWhole = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const isTime = (value: unknown): value is number => typeof value === "number" && value >= 0 && value <= MAX_SONG_MS;

function readSettings(value: unknown): Partial<JamSettings> | null {
  if (typeof value !== "object" || value === null) return null;
  const change: Partial<JamSettings> = {};
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof JamSettings)[]) {
    const on = (value as Record<string, unknown>)[key];
    if (on === undefined) continue;
    if (typeof on !== "boolean") return null;
    change[key] = on;
  }
  return Object.keys(change).length > 0 ? change : null;
}

/** Builds each message anew from its known parts. Null when anything about it is wrong. */
export function readClientMessage(data: unknown): ClientMessage | null {
  if (typeof data !== "string" || data.length > MAX_MESSAGE) return null;
  let from: Record<string, unknown>;
  try {
    from = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof from !== "object" || from === null) return null;
  const { type, id } = from;
  switch (type) {
    case "join": {
      const { version, token } = from;
      const name = cleanName(from.name);
      if (!isWhole(version) || !name) return null;
      const join = { type, version, name, ...(from.duels === true && { duels: true as const }) };
      if (token === undefined) return join;
      return typeof token === "string" && /^[a-f0-9]{32}$/.test(token) ? { ...join, token } : null;
    }
    case "leave":
    case "end":
    case "duelEnd":
      return { type };
    case "duel": {
      const by = Array.isArray(from.by) && from.by.length === 2 && from.by.every(isWhole) ? (from.by as [number, number]) : null;
      return by && isDuelTheme(from.theme) ? { type, theme: from.theme, by } : null;
    }
    case "duelPick": {
      const song = readSong(from.song);
      return song && { type, song };
    }
    case "duelVote":
      return from.side === 0 || from.side === 1 ? { type, side: from.side } : null;
    case "skip":
      return id === undefined ? { type } : isWhole(id) ? { type, id } : null;
    case "clock":
      return typeof from.sent === "number" && Number.isFinite(from.sent) ? { type, sent: from.sent } : null;
    case "add": {
      const song = readSong(from.song);
      const positionMs = from.positionMs ?? 0;
      return song && isTime(positionMs) ? { type, song, positionMs } : null;
    }
    case "remove":
    case "playNow":
      return isWhole(id) ? { type, id } : null;
    case "move":
      return isWhole(id) && isWhole(from.to) ? { type, id, to: from.to } : null;
    case "playing":
      return typeof from.on === "boolean" ? { type, on: from.on } : null;
    case "vote":
      if (typeof from.on !== "boolean" || (id !== undefined && !isWhole(id))) return null;
      return id === undefined ? { type, on: from.on } : { type, on: from.on, id };
    case "seek":
      return isTime(from.positionMs) ? { type, positionMs: from.positionMs } : null;
    case "has":
      return isWhole(id) && (from.has === "looking" || from.has === "yes" || from.has === "no") ? { type, id, has: from.has } : null;
    case "react": {
      const reaction = REACTIONS.find((r) => r === from.reaction);
      return reaction ? { type, reaction } : null;
    }
    case "score":
      return isWhole(id) && isWhole(from.stars) && from.stars >= 1 && from.stars <= MOST_STARS ? { type, id, stars: from.stars } : null;
    case "settings": {
      const change = readSettings(from.change);
      return change && { type, change };
    }
    case "role": {
      const role = from.role === null ? null : ROLES.find((r) => r === from.role);
      return isWhole(from.member) && role !== undefined ? { type, member: from.member, role } : null;
    }
    case "effects": {
      const change = readEffects(from.change);
      return change && { type, change };
    }
    case "hold": {
      const { positionMs } = from;
      const effect = readHold(from.effect);
      if ((from.effect !== null && !effect) || (positionMs !== undefined && !isTime(positionMs))) return null;
      return positionMs === undefined ? { type, effect } : { type, effect, positionMs };
    }
    case "host":
    case "kick":
      return isWhole(from.member) ? { type, member: from.member } : null;
    default:
      return null;
  }
}

/** Where the song is at a moment in the server's time. */
export function positionAt(now: JamPlaying, time: number): number {
  const ms = now.playing ? now.positionMs + (time - now.at) * (now.rate ?? 1) : now.positionMs;
  return Math.max(0, Math.min(now.song.durationMs, ms));
}
