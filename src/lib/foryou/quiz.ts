import { shuffled } from "@/lib/foryou/random";
import { splitGenres } from "@/lib/history/statsRange";
import { albumKey, normalizeText } from "@/lib/local/libraryIndex";
import type { LocalTrack } from "@/lib/local/types";

export type QuizMode = "sound" | "lyrics" | "cover" | "finish" | "first" | "plays" | "since";

/** Games about a single song's name, with hints. The others ask one question with four answers. */
const NAMING: readonly QuizMode[] = ["sound", "lyrics", "cover"];
export const hasHints = (mode: QuizMode) => NAMING.includes(mode);

export const ROUNDS = 10;
/** With fewer songs the answers would repeat too much. */
export const MIN_SONGS = 8;
/** With fewer rounds it isn't much of a game. */
export const MIN_ROUNDS = 4;
export const CHOICES = 4;
/** How much is heard, in seconds, after each hint. */
export const SNIPPETS = [1, 3, 7, 15];
export const HINTS = SNIPPETS.length;

export interface Answer {
  /** The same for everything that would be right. */
  key: string;
  label: string;
  detail: string;
  track: LocalTrack;
  /** What there is to learn about it, such as its year. Only for after the answer. */
  fact?: string;
}

/** A cover belongs to a whole album, so that's what is guessed. */
export function answerFor(track: LocalTrack, mode: QuizMode): Answer {
  const label = mode === "cover" ? track.album : track.title;
  const artist = mode === "cover" ? track.albumArtist || track.artist : track.artist;
  const answer = { label, detail: artist, track };
  return { key: mode === "cover" ? albumKey(track) : nameOf(answer), ...answer };
}

const nameOf = ({ label, detail }: Pick<Answer, "label" | "detail">) => normalizeText(`${label}|${detail}`);

/** What a question was about, to know it again in another game. */
export const askedKey = (track: LocalTrack, mode: QuizMode) => nameOf(answerFor(track, mode));

/** An album that's there twice, such as in two formats, may have a key for each. Nobody can tell those apart. */
export const sameAnswer = (a: Answer, b: Answer) => a.key === b.key || nameOf(a) === nameOf(b);

/** Songs that can be asked about. */
export const canAsk = (track: LocalTrack, mode: QuizMode) =>
  !track.missing && Boolean(track.title.trim()) && (mode !== "cover" || Boolean(track.album.trim())) && (mode !== "sound" || !track.durationMs || track.durationMs >= 30_000);

/** Songs people know come first, because nobody can guess a song they never heard. */
export function pickCandidates(tracks: LocalTrack[], mode: QuizMode, plays: (t: LocalTrack) => number, random: () => number): LocalTrack[] {
  const ranked = tracks
    .filter((t) => canAsk(t, mode))
    .map((track) => ({ track, rank: random() ** (1 / (1 + Math.min(12, plays(track)))) }))
    .sort((a, b) => b.rank - a.rank);
  const seen = new Set<string>();
  const picked: LocalTrack[] = [];
  for (const { track } of ranked) {
    const answer = answerFor(track, mode);
    const name = nameOf(answer);
    if (seen.has(answer.key) || seen.has(name)) continue;
    seen.add(answer.key).add(name);
    picked.push(track);
  }
  return picked;
}

/** The right answer among three wrong ones. Songs of an album often share words and covers, so each comes from another one. */
export function makeChoices(track: LocalTrack, mode: QuizMode, pool: LocalTrack[], random: () => number): Answer[] {
  const right = answerFor(track, mode);
  const albumOf = (t: LocalTrack) => albumKey(t) || normalizeText(`${t.title}|${t.artist}`);
  const genres = new Set(splitGenres(track.genre).map(normalizeText));
  const alike = (t: LocalTrack) => splitGenres(t.genre).some((g) => genres.has(normalizeText(g)));
  const labels = new Set([normalizeText(right.label)]);
  const albums = new Set([albumOf(track)]);
  const wrong: Answer[] = [];
  const take = (list: LocalTrack[], most: number, otherAlbums: boolean) => {
    for (const t of list) {
      if (wrong.length >= most) return;
      const answer = answerFor(t, mode);
      if (!canAsk(t, mode) || labels.has(normalizeText(answer.label)) || (otherAlbums && albums.has(albumOf(t)))) continue;
      labels.add(normalizeText(answer.label));
      albums.add(albumOf(t));
      wrong.push(answer);
    }
  };
  // Looking through a few hundred is enough, also in a huge library
  const some = pool.length > 400 ? Array.from({ length: 400 }, () => pool[Math.floor(random() * pool.length)]) : shuffled(pool, random);
  take(some.filter(alike), 2, true);
  take(some, CHOICES - 1, true);
  if (mode === "sound") take(some, CHOICES - 1, false);
  return shuffled([right, ...wrong], random);
}

const POINTS = [100, 75, 50, 25];
const STREAK_POINTS = 10;
const MAX_STREAK_POINTS = 50;

/** Fewer hints and more right answers in a row give more. Typing the name counts double, because it's harder. */
export function pointsFor(hints: number, streakBefore: number, typed: boolean): number {
  const points = POINTS[Math.min(hints, POINTS.length - 1)];
  return (typed ? points * 2 : points) + Math.min(MAX_STREAK_POINTS, streakBefore * STREAK_POINTS);
}

const words = (text: string) => normalizeText(text).replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();

/** Four lines of lyrics in a row, best without the title in them. Null when there are too few words. */
export function pickLines(lyrics: string, title: string, random: () => number): string[] | null {
  const lines = lyrics
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => words(l).length > 3 && !/^[[(].*[\])]$/.test(l));
  if (lines.length < HINTS) return null;
  // "Song (Remastered)" and "Song feat. Someone" are still sung as "Song", but "T-Shirt" isn't as "T"
  const name = words(title.replace(/\s*[([].*$|\s[-–—]\s.*$|\s(feat|ft|featuring)\b.*$/i, "") || title);
  const tells = (line: string) => name.length > 0 && (/[^\p{Script=Latin}\d\s]/u.test(name) ? words(line).includes(name) : ` ${words(line)} `.includes(` ${name} `));
  const starts = shuffled(Array.from({ length: lines.length - HINTS + 1 }, (_, i) => i), random);
  // The start of a verse that repeats the same line says little
  const different = (at: number) => new Set(lines.slice(at, at + HINTS).map(words)).size;
  const clean = starts.filter((at) => !lines.slice(at, at + HINTS).some(tells));
  const at = [...clean].sort((a, b) => different(b) - different(a))[0] ?? starts[0];
  return lines.slice(at, at + HINTS).map((line) => (tells(line) ? "♪ ♪ ♪" : line));
}

export interface Suggestion extends Answer {
  search: string;
}

/** Everything someone could type, each answer once. */
export function allAnswers(tracks: LocalTrack[], mode: QuizMode): Suggestion[] {
  const seen = new Set<string>();
  const all: Suggestion[] = [];
  for (const track of tracks) {
    if (!canAsk(track, mode)) continue;
    const answer = answerFor(track, mode);
    const search = nameOf(answer);
    if (!seen.has(answer.key) && !seen.has(search)) all.push({ ...answer, search });
    seen.add(answer.key).add(search);
  }
  return all;
}

/** Names that start with the text come before ones that only contain it. */
export function suggest<T extends { search: string }>(answers: T[], typed: string, most = 6): T[] {
  const query = normalizeText(typed).trim();
  if (!query) return [];
  const first: T[] = [];
  const later: T[] = [];
  for (const answer of answers) {
    const at = answer.search.indexOf(query);
    if (at === 0) first.push(answer);
    else if (at > 0 && later.length < most) later.push(answer);
    if (first.length >= most) break;
  }
  return [...first, ...later].slice(0, most);
}

/** The same line counts once, however it's written. */
const lineKey = (line: string) => words(line);

/** Three words, or about as much in a language that writes them without spaces. */
function saysEnough(line: string): boolean {
  const plain = words(line);
  const spaceless = plain.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/gu)?.length ?? 0;
  return plain.split(" ").length > 2 || spaceless >= 5;
}

/** Lines before the one that's asked for. */
const LINES_BEFORE = 3;

/** Some lines of a song and the one that follows, with other lines of its own as wrong answers. Short songs have fewer than three of those. Null when it repeats itself too much. */
export function pickFinish(lyrics: string, random: () => number): { lines: string[]; next: string; wrong: string[] } | null {
  const lines = lyrics.split("\n").map((l) => l.trim()).filter((l) => saysEnough(l) && !/^[[(].*[\])]$/.test(l));
  const starts = shuffled(Array.from({ length: Math.max(0, lines.length - LINES_BEFORE) }, (_, i) => i), random);
  for (const at of starts) {
    const shown = lines.slice(at, at + LINES_BEFORE);
    const next = lines[at + LINES_BEFORE];
    const last = lineKey(shown[LINES_BEFORE - 1]);
    // After a line that comes twice, two answers could be right
    const follows = new Set(lines.flatMap((l, i) => (i + 1 < lines.length && lineKey(l) === last ? [lineKey(lines[i + 1])] : [])));
    if (follows.size > 1 || shown.some((l) => lineKey(l) === lineKey(next))) continue;
    const seen = new Set([...shown, next].map(lineKey));
    const wrong: string[] = [];
    for (const line of shuffled(lines, random)) {
      if (wrong.length >= CHOICES - 1) break;
      if (seen.has(lineKey(line))) continue;
      seen.add(lineKey(line));
      wrong.push(line);
    }
    return { lines: shown, next, wrong };
  }
  return null;
}

/** Adds lines of other songs until there are enough wrong answers. */
export function fillWrong(next: string, wrong: string[], others: readonly string[], random: () => number): string[] {
  const seen = new Set([next, ...wrong].map(lineKey));
  const more = shuffled(others, random).filter((l) => !seen.has(lineKey(l)) && seen.add(lineKey(l)));
  return [...wrong, ...more].slice(0, CHOICES - 1);
}

/** In another order, songs may fit together that didn't before. */
const GROUP_TRIES = 8;

/** Four songs with one that's clearly ahead: the oldest, or the one that was played most. */
export function pickGroup(...from: Parameters<typeof tryGroup>): ReturnType<typeof tryGroup> {
  for (let i = 0; i < GROUP_TRIES; i++) {
    const group = tryGroup(...from);
    if (group) return group;
  }
  return null;
}

function tryGroup(mode: "first" | "plays", pool: LocalTrack[], plays: (t: LocalTrack) => number, used: ReadonlySet<string>, random: () => number): { track: LocalTrack; choices: Answer[] } | null {
  const valueOf = (t: LocalTrack) => (mode === "first" ? t.year ?? 0 : plays(t));
  const picked: LocalTrack[] = [];
  const taken = new Set<string>();
  for (const track of shuffled(pool, random)) {
    if (picked.length >= CHOICES) break;
    const value = valueOf(track);
    const names = [`value ${value}`, `artist ${normalizeText(track.artist)}`, `title ${normalizeText(track.title)}`];
    if (value <= 0 || used.has(track.path) || names.some((n) => taken.has(n))) continue;
    // A close call would be luck. Years are told apart by one, plays have to differ more.
    if (mode === "plays" && picked.some((p) => Math.max(value, valueOf(p)) < Math.min(value, valueOf(p)) * 1.3)) continue;
    names.forEach((n) => taken.add(n));
    picked.push(track);
  }
  if (picked.length < CHOICES) return null;
  const best = [...picked].sort((a, b) => (mode === "first" ? valueOf(a) - valueOf(b) : valueOf(b) - valueOf(a)))[0];
  const fact = (t: LocalTrack) => (mode === "first" ? String(t.year) : `${valueOf(t).toLocaleString()} ${valueOf(t) === 1 ? "play" : "plays"}`);
  return { track: best, choices: picked.map((t) => ({ ...answerFor(t, mode), fact: fact(t) })) };
}

/** Words for a finished game. */
export function verdict(right: number, rounds: number): string {
  const part = right / rounds;
  if (part === 1) return "Flawless. You really know your music.";
  if (part >= 0.8) return "Impressive. Hardly anything got past you.";
  if (part >= 0.5) return "Not bad at all.";
  if (right > 0) return "A good excuse to listen to more music.";
  return "Your library still has some secrets.";
}
