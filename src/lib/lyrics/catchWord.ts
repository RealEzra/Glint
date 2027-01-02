import { plainWords } from "@/lib/lyrics/findWords";
import type { LyricLine } from "@/lib/lyrics/lrclib";
import { buildTimeline } from "@/lib/lyrics/timeline";
import { linePieces } from "@/lib/lyrics/wordWalk";
import { sungWords } from "@/lib/lyrics/words";

/** A game: each line has lost a word, and the singer stays quiet there until it's found. The time is passed in, so all of this can be tested. */

export const CHOICES = 3;
/** Fewer lines than this are hardly a game. */
const LEAST_ROUNDS = 5;
/** Three words need a moment to read. */
const LEAST_MS = 1800;
/** The last word of a line may still be caught this long after it. */
const LATE_MS = 1200;
/** So the last line is over before the next song begins. */
const BEFORE_END_MS = 700;
/** The voice fades in a moment, and no start of the word should be heard. */
const EXACT_AHEAD_MS = 90;
/** When only the line's time is known, the word's is a guess. */
const GUESS_AHEAD_MS = 700;
/** What was caught can be seen for this long. */
const SHOWN_MS = 650;
/** A word like this one is looked for among this many others. */
const LOOKED_AT = 8;

export interface CatchRound {
  before: string;
  word: string;
  after: string;
  timeMs: number;
  /** When the voice goes away. */
  muteMs: number;
  /** When it's too late. */
  untilMs: number;
  choices: string[];
  right: number;
}

export interface CatchGame {
  /** Past the last one when the game is over. */
  round: number;
  /** Choices of this round that weren't it. */
  wrong: number[];
  /** When this round's word was found, in the song's time. */
  foundAt: number | null;
  /** Words found with the first try. */
  caught: number;
  streak: number;
  bestStreak: number;
}

export const NEW_CATCH: CatchGame = { round: 0, wrong: [], foundAt: null, caught: 0, streak: 0, bestStreak: 0 };

/** A word without the commas and brackets around it. */
const BARE = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/su;

/** How words are written inside a line, so that a capital letter doesn't say which one stood at its start. */
function spellings(lines: readonly string[][]): Map<string, string> {
  const found = new Map<string, string>();
  for (const words of lines) {
    words.forEach((word, i) => {
      const key = plainWords(word);
      if (i > 0 || !found.has(key)) found.set(key, i > 0 ? word : word.toLocaleLowerCase());
    });
  }
  return found;
}

/** One line of the song in each round, with a word missing. Empty when the song has too few lines or words. */
export function catchRounds(lines: LyricLine[], durationMs: number, random: () => number): CatchRound[] {
  const sung = buildTimeline(lines, durationMs).filter((item) => item.kind === "lyric").map((item) => ({
    item,
    words: sungWords(item).map((w) => {
      const [, open, bare, close] = BARE.exec(w.text)!;
      return { ...w, open, bare, close, key: plainWords(bare), counts: linePieces(bare).some((p) => p.key) };
    }),
  }));
  const spelled = spellings(sung.map(({ words }) => words.map((w) => w.bare)));
  const pool = [...new Set(sung.flatMap(({ words }) => words.filter((w) => w.counts).map((w) => w.key)))];
  const last = durationMs > 0 ? durationMs - BEFORE_END_MS : Infinity;

  const rounds: CatchRound[] = [];
  let before = "";
  sung.forEach(({ item, words }, i) => {
    const next = sung[i + 1]?.item.timeMs ?? Infinity;
    const untilMs = Math.min(last, next, item.endMs + LATE_MS);
    if (words.length < 2 || untilMs - item.timeMs < LEAST_MS) return;
    const usable = words.flatMap((w, at) => (w.counts && w.key !== before ? [at] : []));
    // A later word leaves time to read, and the song its beginning
    const late = usable.filter((at) => at > 0);
    const from = late.length > 0 ? late : usable;
    if (from.length === 0) return;
    const at = from[Math.floor(random() * from.length)];
    const word = words[at];
    const here = new Set(words.map((w) => w.key));
    const others = pool.filter((key) => !here.has(key));
    if (others.length < CHOICES - 1) return;
    // Some at random, and of those the ones that look most like it
    const some = Array.from({ length: Math.min(LOOKED_AT, others.length) }, () => others.splice(Math.floor(random() * others.length), 1)[0]);
    const unlike = (key: string) => Math.abs(key.length - word.key.length) - (key.slice(-2) === word.key.slice(-2) ? 2 : 0);
    const wrong = some.sort((a, b) => unlike(a) - unlike(b)).slice(0, CHOICES - 1);
    const right = Math.floor(random() * CHOICES);
    const choices = wrong.map((key) => spelled.get(key)!);
    choices.splice(right, 0, spelled.get(word.key)!);
    const text = (part: typeof words) => part.map((w) => w.text + (w.space ? " " : "")).join("");
    before = word.key;
    rounds.push({
      before: text(words.slice(0, at)) + word.open,
      word: word.bare,
      after: word.close + (word.space ? " " : "") + text(words.slice(at + 1)),
      timeMs: item.timeMs,
      muteMs: Math.max(item.timeMs - EXACT_AHEAD_MS, word.startMs - (item.words ? EXACT_AHEAD_MS : GUESS_AHEAD_MS)),
      untilMs, choices, right,
    });
  });
  return rounds.length >= LEAST_ROUNDS ? rounds : [];
}

const move = (game: CatchGame): CatchGame => ({
  ...game, round: game.round + 1, wrong: [], foundAt: null, streak: game.foundAt !== null && game.wrong.length === 0 ? game.streak : 0,
});

/** A wrong word can be followed by another try, which brings the voice back but doesn't count. */
export function pickWord(rounds: readonly CatchRound[], game: CatchGame, choice: number, atMs: number): CatchGame {
  const round = rounds[game.round];
  if (!round || game.foundAt !== null || game.wrong.includes(choice) || !(choice in round.choices)) return game;
  if (choice !== round.right) return { ...game, wrong: [...game.wrong, choice], streak: 0 };
  if (game.wrong.length > 0) return { ...game, foundAt: atMs };
  const streak = game.streak + 1;
  return { ...game, foundAt: atMs, caught: game.caught + 1, streak, bestStreak: Math.max(game.bestStreak, streak) };
}

/** Goes on when the time is over, or when the word was found and the singer got to its line. */
export function passCatch(rounds: readonly CatchRound[], game: CatchGame, atMs: number): CatchGame {
  let now = game;
  for (let round; (round = rounds[now.round]); now = move(now)) {
    const found = now.foundAt !== null && atMs >= round.timeMs && Math.abs(atMs - now.foundAt) >= SHOWN_MS;
    if (!found && atMs < round.untilMs) break;
  }
  return now;
}

/** Whether the singer has to be quiet now. */
export const isMissing = (rounds: readonly CatchRound[], { round, foundAt }: CatchGame, atMs: number): boolean =>
  foundAt === null && round in rounds && atMs >= rounds[round].muteMs && atMs < rounds[round].untilMs;

/** From 0 to 100. Only all of them is 100. */
export const caughtPart = (rounds: readonly CatchRound[], { caught }: CatchGame): number => (rounds.length > 0 ? Math.floor((caught / rounds.length) * 100) : 0);
