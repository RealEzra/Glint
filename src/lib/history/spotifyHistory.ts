/** Reads the "Extended streaming history" that Spotify gives people on request. Runs in a worker, because it can be 200 MB. */
import { COUNTS_AFTER_MS } from "@/lib/history/playMeter";
import { isZip, readZip } from "@/lib/history/zipFile";

/** All that's taken from Spotify's files. They also hold IP addresses, countries and devices, which stay behind. */
export interface SpotifyPlay {
  name: string;
  artist: string;
  album: string;
  /** Spotify writes down when a play ended. */
  endedAt: number;
  listenedMs: number;
  /** It played to its end, so `listenedMs` is how long the song is. */
  whole: boolean;
  /** From a private session. */
  hidden: boolean;
}

export interface SpotifyHistory {
  plays: SpotifyPlay[];
  /** Too short to count. */
  brief: number;
  /** Podcasts, audiobooks and videos. */
  spoken: number;
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
/** Spotify started in 2008. */
const EARLIEST = Date.UTC(2008, 0);
const HISTORY_FILE = /(^|\/)(Streaming_History_|endsong)[^/]*\.json$/i;
/** Far more than Spotify puts in one file. */
const MOST_BYTES = 300_000_000;

export class SpotifyReader {
  private history: SpotifyHistory = { plays: [], brief: 0, spoken: 0 };
  /** The same play can be in two files. */
  private seen = new Set<string>();
  private found = false;
  private shortKind = false;

  constructor(private now = Date.now()) {}

  /** Adds what's in one file. Other JSON files are passed over. */
  add(json: string) {
    let entries: unknown;
    try {
      entries = JSON.parse(json.replace(/^\uFEFF/, ""));
    } catch {
      throw new Error("One of these files is damaged. Download it again.");
    }
    if (!Array.isArray(entries)) return;
    for (const entry of entries as Record<string, unknown>[]) {
      if (typeof entry !== "object" || !entry) continue;
      if ("ts" in entry && "ms_played" in entry) {
        this.found = true;
        this.take(entry);
      } else if ("endTime" in entry && "msPlayed" in entry) this.shortKind = true;
    }
  }

  private take(entry: Record<string, unknown>) {
    const endedAt = Date.parse(text(entry.ts));
    const listenedMs = typeof entry.ms_played === "number" ? Math.round(entry.ms_played) : NaN;
    if (!(endedAt > EARLIEST && endedAt < this.now + 86_400_000) || !Number.isFinite(listenedMs)) return;
    const name = text(entry.master_metadata_track_name);
    const key = `${endedAt} ${listenedMs} ${name || text(entry.episode_name) || text(entry.audiobook_chapter_title)}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    if (listenedMs < COUNTS_AFTER_MS) this.history.brief++;
    else if (!name) this.history.spoken++;
    else {
      this.history.plays.push({
        name,
        artist: text(entry.master_metadata_album_artist_name),
        album: text(entry.master_metadata_album_album_name),
        endedAt,
        listenedMs,
        whole: entry.reason_end === "trackdone",
        hidden: entry.incognito_mode === true,
      });
    }
  }

  /** Throws an error that can be shown as it is when there was nothing to read. */
  finish(): SpotifyHistory {
    if (this.shortKind && !this.found) {
      throw new Error("This is Spotify's short history, which only covers the last year. Ask Spotify for the “Extended streaming history” instead.");
    }
    if (!this.found) throw new Error("There's no Spotify history in here. Choose the archive from Spotify, or the files that start with “Streaming_History”.");
    this.history.plays.sort((a, b) => a.endedAt - b.endedAt);
    return this.history;
  }
}

/** Reads JSON files and archives. `progress` gets how many files are done. */
export async function readSpotifyFiles(files: File[], progress: (done: number, total: number) => void = () => {}): Promise<SpotifyHistory> {
  const parts: { size: number; text: () => Promise<string> }[] = [];
  for (const file of files) {
    if (await isZip(file)) parts.push(...(await readZip(file)).filter((entry) => HISTORY_FILE.test(entry.name)));
    else parts.push(file);
  }
  const reader = new SpotifyReader();
  for (const [i, part] of parts.entries()) {
    progress(i, parts.length);
    if (part.size > MOST_BYTES) throw new Error("One of these files is too big to be a Spotify history.");
    reader.add(await part.text());
  }
  return reader.finish();
}
