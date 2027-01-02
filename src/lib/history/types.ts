export interface ListeningRecord {
  trackId: string;
  name: string;
  artist: string;
  album?: string;
  /** Whose album it is, when that's someone else than the song's artist. */
  albumArtist?: string;
  albumArt?: string;
  source?: string;
  genre?: string;
  year?: number;
  bpm?: number;
  key?: string;
  format?: string;
  durationMs: number;
  /** How long it really played. Missing on plays saved before 0.4, which count as the whole song. */
  listenedMs?: number;
  /** When the play began. Also its key in the database. */
  playedAt: number;
  /** For plays that came from a file instead: when that was, so all of them can be removed together. */
  importId?: number;
}

export const playedMs = (r: ListeningRecord) => r.listenedMs ?? r.durationMs ?? 0;

/** The calendar day in the person's own time zone, such as "2026-12-23". */
export function localDayKey(date: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function formatHour(h: number): string {
  if (h === 0) return "12 AM";
  if (h < 12) return `${h} AM`;
  if (h === 12) return "12 PM";
  return `${h - 12} PM`;
}
