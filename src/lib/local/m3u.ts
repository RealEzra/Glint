import { normalizeText } from "@/lib/local/libraryIndex";
import type { TrackRef } from "@/lib/local/playlists";
import type { LocalTrack } from "@/lib/local/types";

/** One line of a playlist file. */
export interface M3uEntry {
  path: string;
  /** What the file calls the song, usually "Artist - Title". */
  label: string;
  /** 0 when the file doesn't say. */
  durationMs: number;
}

export interface M3uFile {
  name: string;
  entries: M3uEntry[];
}

/** .m3u8 files are UTF-8. Old .m3u files often use Windows' Western European encoding. */
export function decodeM3u(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** #EXTINF:123 key="a, b",Artist - Title */
const INFO = /^#EXTINF:\s*(-?\d+(?:\.\d+)?)((?:"[^"]*"|[^",])*),(.*)$/i;

export function parseM3u(text: string, fileName: string): M3uFile {
  let name = fileName.replace(/\.m3u8?$/i, "").trim();
  let info = { label: "", durationMs: 0 };
  const entries: M3uEntry[] = [];
  for (const raw of text.replace(/^\uFEFF/, "").split(/[\r\n]+/)) {
    const line = raw.trim();
    if (!line) continue;
    if (!line.startsWith("#")) {
      entries.push({ path: line, ...info });
      info = { label: "", durationMs: 0 };
      continue;
    }
    const title = /^#PLAYLIST:(.*)$/i.exec(line)?.[1].trim();
    if (title) name = title;
    const found = INFO.exec(line);
    if (found) info = { label: found[3].trim(), durationMs: Math.max(0, Number(found[1]) * 1000) };
  }
  return { name: name.slice(0, 100) || "Playlist", entries };
}

const oneLine = (text: string) => text.replace(/[\r\n]+/g, " ").trim();

export function writeM3u(name: string, tracks: TrackRef[]): string {
  const lines = ["#EXTM3U", `#PLAYLIST:${oneLine(name)}`];
  for (const t of tracks) {
    lines.push(`#EXTINF:${Math.round(t.durationMs / 1000)},${oneLine(`${t.artist} - ${t.title}`)}`, t.path);
  }
  return `${lines.join("\n")}\n`;
}

/** A file name every system accepts. */
export function m3uFileName(name: string): string {
  const safe = name.replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ").replace(/\s+/g, " ").replace(/^[\s.]+|[\s.]+$/g, "");
  return `${safe || "playlist"}.m3u8`;
}

/** Folder and file names, ready to compare. Windows and phones ignore capitals, so this does too. */
function segments(path: string): string[] {
  return path.normalize("NFC").toLowerCase().split(/[\\/]+/).filter((s) => s && s !== "." && s !== "..");
}

function decoded(path: string): string | null {
  try {
    return /%[0-9a-f]{2}/i.test(path) ? decodeURIComponent(path) : null;
  } catch {
    return null;
  }
}

/** The ways a path can be read. Some players write spaces as %20. */
function readings(path: string): string[] {
  if (/^file:/i.test(path)) {
    const local = path.replace(/^file:(\/\/(localhost(?=\/))?)?/i, "").replace(/^\/+(?=[a-z]:)/i, "");
    return [decoded(local) ?? local];
  }
  if (/^[a-z][a-z0-9+.-]+:\/\//i.test(path)) return []; // internet radio and other streams
  const other = decoded(path);
  return other ? [path, other] : [path];
}

const LENGTH_SLACK_MS = 3000;
const lengthFits = (entry: M3uEntry, track: LocalTrack) =>
  !entry.durationMs || !track.durationMs || Math.abs(entry.durationMs - track.durationMs) <= LENGTH_SLACK_MS;

/** Names such as "01.mp3" or "Track 3.mp3" are in many albums. */
const isPlainNumber = (file: string) => /^(track|titel|audio)?[\d\s._-]*$/i.test(file.replace(/\.[^.]*$/, ""));

const nameKey = (title: string, artist: string) => `${normalizeText(title).trim()}|${normalizeText(artist).trim()}`;

/** Finds library songs for the lines of playlist files, also ones from another computer or player. */
export class M3uMatcher {
  private byFile = new Map<string, { parts: string[]; track: LocalTrack }[]>();
  private byName = new Map<string, LocalTrack[]>();

  constructor(tracks: LocalTrack[]) {
    const add = <T>(map: Map<string, T[]>, key: string, item: T) => {
      const same = map.get(key);
      if (same) same.push(item);
      else map.set(key, [item]);
    };
    for (const track of tracks) {
      const parts = segments(track.path);
      add(this.byFile, parts[parts.length - 1] ?? "", { parts, track });
      add(this.byName, nameKey(track.title, track.artist), track);
    }
  }

  find(entry: M3uEntry): LocalTrack | null {
    let byFileName: LocalTrack | null = null;
    for (const path of readings(entry.path)) {
      const parts = segments(path);
      let best = 0;
      let found: LocalTrack[] = [];
      for (const { parts: theirs, track } of this.byFile.get(parts[parts.length - 1] ?? "") ?? []) {
        let same = 1;
        while (same < parts.length && same < theirs.length && parts[parts.length - 1 - same] === theirs[theirs.length - 1 - same]) same++;
        if (same === parts.length && same === theirs.length) return track;
        if (!lengthFits(entry, track) || same < best) continue;
        if (same > best) found = [];
        best = same;
        found.push(track);
      }
      // Two different songs that fit equally well would be a guess
      const only = found.length > 0 && found.every((t) => nameKey(t.title, t.artist) === nameKey(found[0].title, found[0].artist)) ? found[0] : null;
      if (only && best > 1) return only;
      if (only && (parts.length === 1 || !isPlainNumber(parts[parts.length - 1]))) byFileName ??= only;
    }
    return this.findByLabel(entry) ?? byFileName;
  }

  private findByLabel(entry: M3uEntry): LocalTrack | null {
    // Artists and titles can both have a dash in them
    const words = entry.label.split(" - ");
    for (let i = 1; i < words.length; i++) {
      const same = this.byName.get(nameKey(words.slice(i).join(" - "), words.slice(0, i).join(" - ")));
      const track = same?.find((t) => lengthFits(entry, t));
      if (track) return track;
    }
    return null;
  }
}
