import type { TimedWord } from "@/lib/lyrics/computerLyrics";
import type { LyricLine } from "@/lib/lyrics/lrclib";

/** Where songs without a known length end. */
const UNKNOWN_LENGTH_MS = 600_000;
/** An instrumental part this long is announced with "glint:interlude". */
const LONG_BREAK_MS = 8000;
/** A pause this long after the last word gets its own dots. */
const PAUSE_MS = 4500;

export interface TimelineItem {
  kind: "lyric" | "interlude";
  timeMs: number;
  endMs: number;
  text: string;
  /** Only when they fit the line. */
  words?: TimedWord[];
}

/** Word times that can be trusted for this line. The text may have changed since, such as to Latin letters. */
function usableWords({ text, words }: LyricLine, nextTime: number): TimedWord[] | undefined {
  if (!words?.length || words[words.length - 1].timeMs >= nextTime) return undefined;
  return words.map((w) => w.text).join("") === text ? words : undefined;
}

/** Files often leave out when the last word ends. */
function lastWordEnd(words: TimedWord[], nextTime: number): number {
  const last = words[words.length - 1];
  const guess = last.timeMs + Math.min(1500, 400 + last.text.length * 90);
  return Math.min(nextTime, last.endMs ?? guess);
}

/** The lines with the instrumental parts between them. */
export function buildTimeline(lines: LyricLine[], durationMs: number, interludes = true): TimelineItem[] {
  const songEnd = durationMs || UNKNOWN_LENGTH_MS;
  if (!interludes) {
    return lines.map((line, i) => {
      const next = lines[i + 1]?.timeMs;
      const words = usableWords(line, next ?? songEnd);
      return { kind: "lyric", timeMs: line.timeMs, endMs: next ?? Math.min(songEnd, line.timeMs + 6000), text: line.text, words };
    });
  }

  const items: TimelineItem[] = [];
  const pushInterlude = (timeMs: number, endMs: number) => {
    if (endMs <= timeMs) return;
    const prev = items[items.length - 1];
    if (prev?.kind === "interlude") prev.endMs = Math.max(prev.endMs, endMs);
    else items.push({ kind: "interlude", timeMs, endMs, text: "..." });
  };

  if (lines[0]?.timeMs >= 4000) pushInterlude(0, lines[0].timeMs);

  lines.forEach((line, i) => {
    const { timeMs, text } = line;
    const nextTime = lines[i + 1]?.timeMs ?? songEnd;
    const gap = Math.max(0, nextTime - timeMs);
    if (!text || text === "♪") {
      if (gap >= 1200) pushInterlude(timeMs, nextTime);
      return;
    }

    const words = usableWords(line, nextTime);
    if (words) {
      const endMs = Math.max(timeMs + 1, lastWordEnd(words, nextTime));
      items.push({ kind: "lyric", timeMs, endMs, text, words });
      if (nextTime - endMs >= PAUSE_MS) pushInterlude(endMs, nextTime);
    } else if (gap >= 10_000) {
      const singMs = Math.min(gap - PAUSE_MS, Math.max(3500, Math.min(7200, text.length * 110 + 1800)));
      items.push({ kind: "lyric", timeMs, endMs: timeMs + singMs, text });
      pushInterlude(timeMs + singMs, nextTime);
    } else {
      const breathMs = Math.min(200, Math.round(gap * 0.06));
      const naturalMs = Math.max(2600, text.length * 145 + 1600);
      items.push({ kind: "lyric", timeMs, endMs: Math.max(timeMs + 500, Math.min(nextTime - breathMs, timeMs + naturalMs)), text });
    }
  });
  return items;
}

/** The instrumental parts that are long enough for the screen to change. */
export function longBreaks(lines: LyricLine[], durationMs: number): TimelineItem[] {
  return buildTimeline(lines, durationMs).filter(
    (item) => item.kind === "interlude" && item.endMs - item.timeMs >= LONG_BREAK_MS && (durationMs > 0 || item.endMs < UNKNOWN_LENGTH_MS)
  );
}

/** The last item that has started, or -1 before the first. */
export function itemAt(timeline: readonly { timeMs: number }[], atMs: number): number {
  let index = -1;
  while (index + 1 < timeline.length && timeline[index + 1].timeMs <= atMs) index++;
  return index;
}

/** How long the sweep over a line takes. */
export const itemSpan = ({ timeMs, endMs }: TimelineItem) => Math.max(350, endMs - timeMs);

/** How much of a line has been sung, from 0 to 1. */
export const itemProgress = (item: TimelineItem, atMs: number) => Math.max(0, Math.min(1, (atMs - item.timeMs) / itemSpan(item)));

/** Where to play from so that a line is the current one. A positive offset shows lines earlier. */
export const seekTarget = (lineMs: number, offsetMs: number) => Math.max(0, Math.ceil(lineMs - offsetMs));

interface Position {
  progressMs: number;
  progressUpdatedAt: number;
  speed: number;
}

/** Whether the position moved by more than the time that passed, like when someone drags along the song. */
export function isJump(before: Position, after: Position): boolean {
  const passed = Math.max(0, Math.min(2000, after.progressUpdatedAt - before.progressUpdatedAt)) * before.speed;
  return Math.abs(after.progressMs - before.progressMs - passed) > 20;
}
