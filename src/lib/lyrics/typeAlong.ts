import { plainWords } from "@/lib/lyrics/findWords";
import type { LyricLine } from "@/lib/lyrics/lrclib";
import { buildTimeline } from "@/lib/lyrics/timeline";

/** A typing game: write each line while it is sung. The time is passed in, so all of this can be tested. */

/** A line may still be finished this long after the next one begins. */
const LATE_MS = 1500;
/** So the last line is over before the next song begins. */
const BEFORE_END_MS = 700;
/** Songs blend for up to 12 seconds, and the position is a moment old. */
const BLEND_MS = 13_000;
/** How many songs keep their best result. */
const MOST_BESTS = 300;

interface Letter {
  key: string;
  /** Which character of the line it belongs to. */
  char: number;
  word: number;
}

export interface TypeLine {
  /** Character by character, as it's shown. */
  chars: string[];
  /** What has to be typed. Case, accents and punctuation don't matter. */
  letters: Letter[];
  timeMs: number;
  /** When it's too late. */
  untilMs: number;
}

export interface TypeGame {
  /** The line to type. Past the last one when the game is over. */
  line: number;
  /** How many of its letters are behind. */
  at: number;
  /** Whether one of its letters was skipped. */
  skipped: boolean;
  hits: number;
  wrong: number;
  /** Lines typed to the end in time. */
  done: number;
  /** How many of those in a row. */
  streak: number;
  bestStreak: number;
  /** Whether a wrong key was hit in this line. */
  slipped: boolean;
  /** Whole lines in a row without any wrong key. */
  clean: number;
}

export const NEW_GAME: TypeGame = { line: 0, at: 0, skipped: false, hits: 0, wrong: 0, done: 0, streak: 0, bestStreak: 0, slipped: false, clean: 0 };

/** Letters that aren't on other keyboards, as people type them there. Accents are gone by then. */
const OTHER_LETTERS: Record<string, string> = { ß: "ss", ø: "o", æ: "ae", œ: "oe", ł: "l", đ: "d", ð: "d", ħ: "h", ŧ: "t", ı: "i", þ: "th" };
/** The same for the lyrics and for what's typed, so the letter itself is right too. */
const typable = (text: string) => plainWords(text).replace(/[ßøæœłđðħŧıþ]/g, (c) => OTHER_LETTERS[c]);

function toLetters(chars: readonly string[]): Letter[] {
  const letters: Letter[] = [];
  let word = 0;
  chars.forEach((c, char) => {
    const keys = typable(c).replace(/ /g, "");
    // An apostrophe is part of its word
    if (!keys && !/['’]/.test(c) && letters[letters.length - 1]?.word === word) word++;
    for (const key of keys) letters.push({ key, char, word });
  });
  return letters;
}

/** The lines to type, without the ones that are only sounds like "♪". */
export function typeLines(lines: LyricLine[], durationMs: number): TypeLine[] {
  const sung = buildTimeline(lines, durationMs).flatMap(({ kind, text, timeMs, endMs }) => {
    const chars = Array.from(text.normalize("NFC"));
    const letters = kind === "lyric" ? toLetters(chars) : [];
    return letters.length > 0 ? [{ chars, letters, timeMs, endMs }] : [];
  });
  const last = durationMs > 0 ? durationMs - BEFORE_END_MS : Infinity;
  return sung.map(({ chars, letters, timeMs, endMs }, i) => ({
    chars, letters, timeMs, untilMs: Math.min(last, Math.max(endMs, sung[i + 1]?.timeMs ?? 0) + LATE_MS),
  }));
}

/** One line ahead of the singer is fine, so there's time to read. More would take the song out of it. */
export const mayType = (lines: readonly TypeLine[], { line }: TypeGame, atMs: number): boolean =>
  line < lines.length && (line === 0 || atMs >= lines[line - 1].timeMs);

function nextLine(game: TypeGame, whole: boolean): TypeGame {
  const streak = whole ? game.streak + 1 : 0;
  return { ...game, line: game.line + 1, at: 0, skipped: false, done: game.done + (whole ? 1 : 0), streak, bestStreak: Math.max(game.bestStreak, streak), slipped: false, clean: whole && !game.slipped ? game.clean + 1 : 0 };
}

/** What was typed since the last time. A wrong letter doesn't count as typed, and a space gives up on the word. */
export function typeText(lines: readonly TypeLine[], game: TypeGame, text: string, atMs: number): TypeGame {
  // "'" goes without a space, so that "don't" stays one word
  const keys = Array.from(text.normalize("NFC")).map((c) => (/['’]/.test(c) ? "" : typable(c) || " ")).join("");
  let now = game;
  for (const key of keys) {
    if (!mayType(lines, now, atMs)) break;
    const { letters } = lines[now.line];
    const due = letters[now.at];
    if (key === " ") {
      const inWord = now.at > 0 && letters[now.at - 1].word === due.word;
      if (!inWord || letters[letters.length - 1].word === 0) continue;
      let at = now.at;
      while (letters[at]?.word === due.word) at++;
      now = { ...now, at, skipped: true, clean: 0 };
    } else if (key === due.key) now = { ...now, at: now.at + 1, hits: now.hits + 1 };
    else now = { ...now, wrong: now.wrong + 1, slipped: true, clean: 0 };
    if (now.at >= letters.length) now = nextLine(now, !now.skipped);
  }
  return now;
}

/**
 * What's new in a word that a phone keyboard is still putting together. `given` counted already. When the keyboard
 * corrected what came before, its letters stay as they were typed.
 */
export const composed = (given: string, now: string): string => (now.startsWith(given) ? now.slice(given.length) : "");

/** Whether the next song only took over because this one was nearly through, such as when songs blend. */
export const endsWithSong = (lines: readonly { timeMs: number }[], atMs: number, durationMs: number): boolean =>
  lines.length > 0 && (atMs >= lines[lines.length - 1].timeMs || (durationMs > 0 && atMs >= durationMs - BLEND_MS));

/** Leaves the lines behind that the singer is through with. */
export function passTime(lines: readonly TypeLine[], game: TypeGame, atMs: number): TypeGame {
  let now = game;
  while (now.line < lines.length && atMs >= lines[now.line].untilMs) now = nextLine(now, false);
  return now;
}

/** From 0 to 100: how much of the song was typed. Only all of it is 100. */
export function typedPart(lines: readonly TypeLine[], { hits }: TypeGame): number {
  const all = lines.reduce((sum, l) => sum + l.letters.length, 0);
  return all > 0 ? Math.floor((hits / all) * 100) : 0;
}

/** From 0 to 100: how many of the keys were the right ones. */
export const accuracy = ({ hits, wrong }: TypeGame): number => (hits + wrong > 0 ? Math.floor((hits / (hits + wrong)) * 100) : 0);

/** How many of a line's characters are behind. The ones that needn't be typed go with the letter before them. */
export const charsBehind = ({ chars, letters }: TypeLine, at: number): number => letters[at]?.char ?? chars.length;

/**
 * How many characters of the original line are behind when its Latin letters are typed up to `at`. Word by word where
 * both have the same words, and otherwise by how much of the line is done.
 */
export function originalBehind(original: readonly string[], { letters }: TypeLine, at: number): number {
  if (at >= letters.length) return original.length;
  const words: [from: number, to: number][] = [];
  original.forEach((c, i) => {
    if (/\s/.test(c)) return;
    const last = words[words.length - 1];
    if (last && last[1] === i) last[1] = i + 1;
    else words.push([i, i + 1]);
  });
  if (words.length < 2 || words.length !== letters[letters.length - 1].word + 1) return Math.floor((original.length * at) / letters.length);
  const { word } = letters[at];
  const first = letters.findIndex((l) => l.word === word);
  const size = letters.filter((l) => l.word === word).length;
  const [from, to] = words[word];
  return from + Math.floor(((to - from) * (at - first)) / size);
}

/** The languages written in letters that Latin ones can stand in for. */
const OTHER_SCRIPTS = /^(ja|ko|zh|ru|uk|be|bg|sr|mk|kk|ky|mn|el)\b/i;
/** Whoever has Glint or the computer in such a language likely has the keyboard for it too. */
export const hasOwnKeyboard = (languages: readonly string[]) => languages.some((l) => OTHER_SCRIPTS.test(l));

export type TypeBests = Record<string, number>;

export function readBests(saved: unknown): TypeBests {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
  return Object.fromEntries(Object.entries(saved).filter(([, part]) => typeof part === "number" && part >= 0 && part <= 100));
}

/** The better result of each song. Songs that are only in a backup count as played longest ago. */
export function mergeBests(ours: TypeBests, theirs: TypeBests): TypeBests {
  const merged = { ...Object.fromEntries(Object.entries(theirs).filter(([song]) => !(song in ours))), ...ours };
  for (const [song, part] of Object.entries(theirs)) merged[song] = Math.max(merged[song], part);
  return Object.fromEntries(Object.entries(merged).slice(-MOST_BESTS));
}

/** Keeps a result if it's the song's best. The songs that were played longest ago are forgotten first. */
export function keepBest(bests: TypeBests, song: string, part: number): TypeBests {
  const { [song]: before = 0, ...others } = bests;
  return Object.fromEntries([...Object.entries(others), [song, Math.max(before, part)] as const].slice(-MOST_BESTS));
}
