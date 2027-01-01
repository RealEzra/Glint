// How the desktop app shares a song's lyrics with the web player and the Car Thing.
// deskthing-app uses this file too, so it can't import anything with "@/".

export interface TimedWord {
  timeMs: number;
  /** With the space after it. All words together are the text of the line. */
  text: string;
  /** Left out when the word lasts until the next one. */
  endMs?: number;
}

export interface TimedLine {
  timeMs: number;
  text: string;
  /** Only some files have these. */
  words?: TimedWord[];
}

/** What the desktop app knows about the playing song's lyrics without asking LRCLIB. */
export interface ComputerLyrics {
  title: string;
  artist: string;
  /** From the .lrc file or music file, or picked by the person. */
  lyrics: {
    id: number;
    trackName: string;
    artistName: string;
    instrumental: boolean;
    syncedLines: TimedLine[];
    plainLyrics: string | null;
    source?: "file" | "tags" | "server" | "own";
  } | null;
  /** Nothing better is online: the person picked these or hid them, or they have timing. */
  final: boolean;
  hidden: boolean;
  /** Timing for this song. Positive shows the words earlier. */
  offsetMs: number;
}

/** The computer needs a moment to read the file when a song starts. */
export const COMPUTER_WAIT_MS = 2500;

const plain = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "") || text.trim();
const firstArtist = (artist: string) => plain(artist.split(/[,;]/)[0]);

export function isSameSong(a: { title: string; artist: string }, b: { title: string; artist: string }): boolean {
  return plain(a.title) === plain(b.title) && firstArtist(a.artist) === firstArtist(b.artist);
}

const earlier = (timeMs: number, offsetMs: number) => Math.max(0, timeMs - offsetMs);

export const shiftWords = (words: TimedWord[], offsetMs: number): TimedWord[] =>
  words.map((w) => ({ ...w, timeMs: earlier(w.timeMs, offsetMs), ...(w.endMs !== undefined && { endMs: earlier(w.endMs, offsetMs) }) }));

export function shiftLines<T extends TimedLine>(lines: T[], offsetMs: number): T[] {
  if (offsetMs === 0) return lines;
  return lines.map((l) => ({ ...l, timeMs: earlier(l.timeMs, offsetMs), ...(l.words && { words: shiftWords(l.words, offsetMs) }) }));
}

/** Null when the computer has nothing yet. Undefined when it can't be reached or its Glint is too old. */
export async function fetchComputerLyrics(baseUrl: string): Promise<ComputerLyrics | null | undefined> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1200);
  try {
    const res = await fetch(`${baseUrl}/api/lyrics`, { signal: controller.signal });
    return res.ok ? ((await res.json()) as ComputerLyrics | null) : undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** How long to leave LRCLIB alone after it didn't answer. */
export const ASK_AGAIN_MS = 60_000;

/** Keeps the synced lines of the playing song up to date, for screens that only show those. */
export class LyricsFollower<T extends { title: string; artist: string; durationMs?: number }> {
  private song = "";
  private since = 0;
  private shown = "[]";
  private online: Promise<TimedLine[]> | null = null;
  private askedLength = false;
  private askAgainAt = 0;
  private computer: ComputerLyrics | null | undefined;
  private version: number | undefined;
  private started = 0;
  private finished = 0;

  /** `askOnline` throws when it couldn't find out, and is asked again later. */
  constructor(
    private readonly askOnline: (track: T) => Promise<TimedLine[]>,
    private readonly show: (lines: TimedLine[]) => void
  ) {}

  /**
   * Call this regularly, since lyrics can be changed on the computer while a song plays.
   * `version` is `lyricsVersion` from /api/state. Without it, the computer is asked each time.
   */
  async update(track: T | null, baseUrl: string, version?: number): Promise<void> {
    const song = track ? `${track.title}\n${track.artist}` : "";
    if (song !== this.song) {
      this.song = song;
      this.since = Date.now();
      this.online = null;
      this.askAgainAt = 0;
      this.put([]);
    }
    if (!track) return;

    const turn = ++this.started;
    // Answers can arrive out of order
    const isOld = () => this.song !== song || turn < this.finished;
    if (version === undefined || version !== this.version || this.computer === undefined) {
      const answer = await fetchComputerLyrics(baseUrl);
      if (isOld()) return;
      this.computer = answer;
      this.version = version;
    }
    const computer = this.computer;
    const ours = computer && isSameSong(computer, track) ? computer : null;
    // The computer may still be on the last song
    if (!ours && computer !== undefined && Date.now() - this.since < COMPUTER_WAIT_MS) return;

    let lines = ours?.lyrics?.syncedLines ?? [];
    if (!ours?.final) {
      // Some players only know the length a moment later, and then the lyrics that fit can be told apart
      if (track.durationMs && !this.askedLength) this.online = null;
      if (!this.online && Date.now() >= this.askAgainAt) {
        this.askedLength = Boolean(track.durationMs);
        this.online = this.askOnline(track);
      }
      const online = this.online;
      try {
        if (online) lines = await online;
      } catch {
        if (this.online === online) {
          this.online = null;
          this.askAgainAt = Date.now() + ASK_AGAIN_MS;
        }
      }
      if (isOld()) return;
    }
    this.finished = turn;
    this.put(shiftLines(lines, ours?.offsetMs ?? 0));
  }

  private put(lines: TimedLine[]) {
    const key = JSON.stringify(lines);
    if (key === this.shown) return;
    this.shown = key;
    this.show(lines);
  }
}
