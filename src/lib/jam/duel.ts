/** Song duels: two people pick a song for the same theme, and the others vote which one plays. The server uses this too. */
import type { JamDuel, JamSong } from "./protocol";

/** Long enough to look through a library. */
export const PICK_MS = 2 * 60_000;
export const VOTE_MS = 45_000;
/** The result stays on the screen this long. */
export const RESULT_MS = 25_000;
/** Two who pick, and at least one who votes. */
export const DUEL_PEOPLE = 3;

/** What's known about a song without listening to it. Friends' songs only have the first two. */
export interface Facts {
  title: string;
  durationMs: number;
  year?: number;
  bpm?: number;
}

const named = (word: string) => ({ text: `“${word}” in its name`, fits: (s: Facts) => s.title.toLowerCase().includes(word) });
const from = (text: string, first: number, last: number) => ({ text, fits: (s: Facts) => s.year !== undefined && s.year >= first && s.year <= last });

/** Each goes after "A song with" or "A song", so they all read the same. Only things that Glint knows for sure. */
const THEMES = {
  night: named("night"),
  love: named("love"),
  sun: named("sun"),
  rain: named("rain"),
  dance: named("dance"),
  home: named("home"),
  fire: named("fire"),
  blue: named("blue"),
  question: { text: "a question mark in its name", fits: (s) => /[?？؟]/.test(s.title) },
  number: { text: "a number in its name", fits: (s) => /\p{Nd}/u.test(s.title) },
  word: { text: "a name of one word", fits: (s) => /^[\p{L}\p{M}\p{N}'’-]+$/u.test(s.title.trim()) },
  short: { text: "less than two and a half minutes", fits: (s) => s.durationMs > 0 && s.durationMs < 150_000 },
  long: { text: "more than six minutes", fits: (s) => s.durationMs > 360_000 },
  old: from("a release before 1980", 1000, 1979),
  eighties: from("a release in the 80s", 1980, 1989),
  nineties: from("a release in the 90s", 1990, 1999),
  noughties: from("a release in the 2000s", 2000, 2009),
  fast: { text: "more than 140 beats a minute", fits: (s) => (s.bpm ?? 0) > 140 },
  slow: { text: "less than 80 beats a minute", fits: (s) => s.bpm !== undefined && s.bpm > 0 && s.bpm < 80 },
} satisfies Record<string, { text: string; fits: (song: Facts) => boolean }>;

export type DuelTheme = keyof typeof THEMES;
export const DUEL_THEMES = Object.keys(THEMES) as DuelTheme[];
export const isDuelTheme = (theme: unknown): theme is DuelTheme => DUEL_THEMES.includes(theme as DuelTheme);

/** A newer server may know more of them. */
export const themeText = (theme: string): string => (isDuelTheme(theme) ? THEMES[theme].text : "something special");
export const fitsTheme = (theme: string, song: Facts): boolean => !isDuelTheme(theme) || THEMES[theme].fits(song);

export interface SavedDuel {
  theme: DuelTheme;
  by: [number, number];
  picks: [JamSong | null, JamSong | null];
  votes: { member: number; side: 0 | 1 }[];
  phase: JamDuel["phase"];
  until: number;
}

const count = (duel: SavedDuel, side: 0 | 1) => duel.votes.filter((v) => v.side === side).length;

/** Both on a tie. Someone whose song isn't there can't win. */
export function winnersOf(duel: SavedDuel): (0 | 1)[] {
  const there = ([0, 1] as const).filter((side) => duel.picks[side]);
  const most = Math.max(...there.map((side) => count(duel, side)));
  return there.filter((side) => count(duel, side) === most);
}

/** Two people with the same idea. */
export function samePick([a, b]: readonly [JamSong | null, JamSong | null]): boolean {
  const key = (song: JamSong) => `${song.title}\n${song.artist}`.toLowerCase();
  return Boolean(a && b) && key(a!) === key(b!);
}

/** What everyone sees. A pick is a secret until both are there, and so is who voted for which. */
export const showDuel = (duel: SavedDuel): JamDuel => ({
  theme: duel.theme,
  by: duel.by,
  phase: duel.phase,
  until: duel.until,
  picked: [duel.picks[0] !== null, duel.picks[1] !== null],
  songs: duel.phase === "picking" ? null : duel.picks,
  voted: duel.votes.map((v) => v.member),
  result: duel.phase === "over" ? { votes: [count(duel, 0), count(duel, 1)], winners: winnersOf(duel) } : null,
});
