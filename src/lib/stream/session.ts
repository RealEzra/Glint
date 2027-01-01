/** Songs played on stream. They come from the listening history, so nothing is written down twice. */
import type { ListeningRecord } from "@/lib/history/types";
import { formatDuration } from "@/lib/utils";

export interface StreamSession {
  startedAt: number;
  /** Null while the stream runs. */
  endedAt: number | null;
}

export interface StreamSong {
  title: string;
  artist: string;
  playedAt: number;
  /** Since the stream began. */
  atMs: number;
}

const KEPT = 30;

export function readSessions(saved: unknown): StreamSession[] {
  if (!Array.isArray(saved)) return [];
  return saved
    .filter((s): s is StreamSession => Number.isFinite(s?.startedAt) && (s.endedAt === null || Number.isFinite(s.endedAt)))
    .map(({ startedAt, endedAt }) => ({ startedAt, endedAt }))
    .slice(0, KEPT);
}

/** Newest first. */
export const startSession = (sessions: StreamSession[], now: number): StreamSession[] =>
  [{ startedAt: now, endedAt: null }, ...endSession(sessions, now)].slice(0, KEPT);

export const endSession = (sessions: StreamSession[], now: number): StreamSession[] =>
  sessions.map((s) => (s.endedAt === null ? { ...s, endedAt: now } : s));

/** Includes the song that was already playing when the stream began. */
export function songsPlayed({ startedAt, endedAt }: StreamSession, history: ListeningRecord[]): StreamSong[] {
  return history
    .filter((p) => p.playedAt < (endedAt ?? Infinity) && (p.playedAt >= startedAt || p.playedAt + (p.listenedMs ?? p.durationMs) > startedAt))
    .sort((a, b) => a.playedAt - b.playedAt)
    .map((p) => ({ title: p.name, artist: p.artist, playedAt: p.playedAt, atMs: Math.max(0, p.playedAt - startedAt) }));
}

/** One line of text, since a title with a line break would look like two songs. */
const line = (text: string) => text.replace(/\s+/g, " ").trim();

/** Timestamps like "1:02:03", which YouTube turns into links in a description. */
export const songsAsText = (songs: StreamSong[]) =>
  songs.map((s) => `${formatDuration(s.atMs)} ${line(s.artist ? `${s.artist} - ${s.title}` : s.title)}`).join("\n");

/** Spreadsheets run cells that begin like a formula, and a song can be called anything. */
function cell(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const songsAsCsv = (songs: StreamSong[]) =>
  // The mark at the start makes Excel read accents correctly
  "\uFEFF" + ["Time in stream,Played at,Title,Artist", ...songs.map((s) =>
    [formatDuration(s.atMs), new Date(s.playedAt).toISOString(), cell(line(s.title)), cell(line(s.artist))].join(",")
  )].join("\r\n") + "\r\n";
