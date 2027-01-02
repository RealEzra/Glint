/** Guess the song for a room: the TV asks, phones answer. The rules only, so songs, sound and the time come from outside. */
import { MIN_ROUNDS, ROUNDS, sameAnswer } from "@/lib/foryou/quiz";
import { type QuizRound, rightAnswer } from "@/lib/foryou/quizRounds";

export type PartyGame = "cover" | "sound" | "finish" | "first" | "plays";
export const PARTY_GAMES: { id: PartyGame; label: string }[] = [
  { id: "cover", label: "From the cover" },
  { id: "sound", label: "From the sound" },
  { id: "finish", label: "Finish the lyric" },
  { id: "first", label: "Which came first?" },
  { id: "plays", label: "Which was played more?" },
];
/** What's asked in each round. */
export const PARTY_QUESTIONS: Record<PartyGame, string> = {
  cover: "Which album is this?",
  sound: "Which song is this?",
  finish: "What comes next?",
  first: "Which of these came out first?",
  plays: "Which of these was played the most here?",
};
const TOO_FEW: Record<PartyGame, string> = {
  cover: "This game needs a few different albums with covers in your library.",
  sound: "Glint couldn't open enough songs from your library.",
  finish: "This game needs more songs with lyrics in your library.",
  first: "This game needs more songs in your library whose files say when they came out.",
  plays: "This game needs a longer listening history.",
};

export const MOST_PLAYERS = 6;
export const NAME_LENGTH = 16;
/** Time to answer. */
export const QUESTION_MS = 20_000;
/** How long the right answer stays before the next song. */
export const REVEAL_MS = 7000;
/** Everyone's phone asks about every second, so by then it's locked or gone. The others don't wait for it. */
const AWAY_AFTER_MS = 8000;
/** Long enough that a locked phone keeps its place, unless someone else wants to play. */
const FREE_PLACE_AFTER_MS = 30_000;
/** Without a TV nobody sees the questions. */
export const NO_SCREEN_MS = 20_000;
const POINTS = 100;
/** The part of the points that needs a quick answer. */
const FAST_POINTS = 50;

/** Checked by src-tauri/src/quiz.rs. */
export type QuizAction =
  | { type: "open"; game: PartyGame }
  | { type: "start" }
  | { type: "next" }
  | { type: "close" }
  | { type: "join"; name: string }
  | { type: "leave" }
  | { type: "answer"; round: number; choice: number };

export interface QuizPlayerView {
  name: string;
  /** Its color, from 0 to 5. The same for the whole game. */
  color: number;
  score: number;
  /** Points from this round. Only after the answer. */
  gained: number;
  answered: boolean;
  /** What they chose. Only after the answer. */
  picked: number | null;
  away: boolean;
}

export interface QuizView {
  on: true;
  /** Different for each game, so a picture from the last one isn't shown again. */
  id: string;
  game: PartyGame;
  phase: "lobby" | "loading" | "question" | "answer" | "end";
  /** From 1. */
  round: number;
  rounds: number;
  leftMs: number;
  choices: { label: string; detail: string }[];
  /** The lines before the one that's asked for. */
  lines: string[];
  /** Only once the round is over. */
  right: number | null;
  players: QuizPlayerView[];
  /** The place in `players` of whoever asked. */
  you: number | null;
  /** What this player chose, which nobody else sees yet. */
  yourChoice: number | null;
  problem: string;
}

/** Says something to the person who asked, like that a name is taken. */
export class QuizProblem extends Error {}

export interface PartyTools {
  prepare: (game: PartyGame) => Promise<QuizRound[]>;
  /** Plays the song from here, or stops it with null. */
  hear: (round: QuizRound | null) => void;
  /** The game is on, so music would give things away or play at the same time. */
  quiet: (on: boolean) => void;
  now: () => number;
  id: () => string;
}

interface Player {
  key: string;
  name: string;
  color: number;
  score: number;
  gained: number;
  choice: number | null;
  seenAt: number;
}

export function readName(name: string): string {
  return [...name.replace(/[\p{C}\s]+/gu, " ").trim()].slice(0, NAME_LENGTH).join("").trim();
}

/** Half of the points are for being right, and the other half for being fast. */
export const partyPoints = (tookMs: number, double = false) => (POINTS - Math.round(FAST_POINTS * Math.min(1, Math.max(0, tookMs / QUESTION_MS)))) * (double ? 2 : 1);

/** The last round counts double, so nobody is out of it before the end. */
export const countsDouble = ({ round, rounds }: Pick<QuizView, "round" | "rounds">) => round === rounds;

/** One evening of it. The players stay from one game to the next. */
export class PartyQuiz {
  private game: PartyGame;
  private id: string;
  private phase: QuizView["phase"] = "lobby";
  private players: Player[] = [];
  private rounds: QuizRound[] = [];
  private spare: QuizRound[] = [];
  private index = 0;
  private endsAt = 0;
  private startedAt = 0;
  private problem = "";
  private screenAt: number;
  private isQuiet = false;
  over = false;

  constructor(game: PartyGame, private readonly tools: PartyTools) {
    this.game = game;
    this.id = tools.id();
    this.screenAt = tools.now();
  }

  /** `player` is who asks, as the server knows them. A screen that only shows the game has none. */
  look(player: string | null, screen: boolean): QuizView {
    const now = this.tools.now();
    if (screen) this.screenAt = now;
    const me = this.players.find((p) => p.key === player);
    if (me) me.seenAt = now;
    this.tick();
    const told = this.phase === "answer";
    const round = told || this.phase === "question" ? this.rounds[this.index] : undefined;
    const you = this.players.findIndex((p) => p.key === player);
    return {
      on: true,
      id: this.id,
      game: this.game,
      phase: this.phase,
      round: this.index + 1,
      rounds: this.rounds.length,
      leftMs: round ? Math.max(0, this.endsAt - now) : 0,
      choices: round?.choices.map(({ label, detail, fact }) => ({ label, detail: told && fact ? `${fact} · ${detail}` : detail })) ?? [],
      lines: this.game === "finish" ? round?.lines ?? [] : [],
      right: round && told ? this.rightOf(round) : null,
      players: this.players.map((p) => ({
        name: p.name,
        color: p.color,
        score: p.score,
        gained: told ? p.gained : 0,
        answered: round !== undefined && p.choice !== null,
        picked: told ? p.choice : null,
        away: this.isAway(p),
      })),
      you: you < 0 ? null : you,
      yourChoice: round && me ? me.choice : null,
      problem: this.problem,
    };
  }

  /** Time passes here, and with every question from a screen, since a hidden window's own timers are slow. */
  tick() {
    const now = this.tools.now();
    if (this.over) return;
    if (now - this.screenAt > NO_SCREEN_MS) return this.close();
    if (this.phase === "question" && (now >= this.endsAt || this.everyoneAnswered())) this.reveal();
    else if (this.phase === "answer" && now >= this.endsAt) this.next();
  }

  async act(player: string | null, action: QuizAction): Promise<void> {
    // First, or the round could end without the phone that's just answering
    const asking = this.players.find((p) => p.key === player);
    if (asking) asking.seenAt = this.tools.now();
    this.tick();
    if (this.over) return;
    switch (action.type) {
      case "open":
        if (this.phase === "question" || this.phase === "answer" || this.phase === "loading") throw new QuizProblem("A game is running.");
        this.game = action.game;
        this.problem = "";
        this.phase = "lobby";
        return;
      case "start":
        return this.start();
      case "next":
        if (this.phase === "question") this.reveal();
        else if (this.phase === "answer") this.next();
        return;
      case "close":
        return this.close();
      case "join":
        return this.join(player, action.name);
      case "leave":
        this.players = this.players.filter((p) => p.key !== player);
        return;
      case "answer": {
        const me = this.players.find((p) => p.key === player);
        // Too late, or a second try
        if (!me || this.phase !== "question" || action.round !== this.index + 1 || me.choice !== null) return;
        const round = this.rounds[this.index];
        if (!round.choices[action.choice]) return;
        me.choice = action.choice;
        me.gained = action.choice === this.rightOf(round) ? partyPoints(this.tools.now() - this.startedAt, countsDouble({ round: this.index + 1, rounds: this.rounds.length })) : 0;
        this.tick();
      }
    }
  }

  /** A song that can't be played makes room for a spare one. */
  songFailed(round: QuizRound) {
    if (this.phase !== "question" || this.rounds[this.index] !== round) return;
    const next = this.spare.shift();
    if (next) this.rounds[this.index] = next;
    else this.rounds.splice(this.index, 1);
    this.ask();
  }

  coverRound(number: number): QuizRound | null {
    const shown = this.phase === "answer" || (this.phase === "question" && this.game === "cover");
    return shown && number === this.index + 1 ? this.rounds[this.index] : null;
  }

  hint(): number | null {
    return this.phase === "question" ? this.rightOf(this.rounds[this.index]) : null;
  }

  close() {
    if (this.over) return;
    this.over = true;
    this.tools.hear(null);
    this.setQuiet(false);
  }

  private isAway = (p: Player) => this.tools.now() - p.seenAt > AWAY_AFTER_MS;

  private rightOf(round: QuizRound): number {
    const answer = rightAnswer(round, this.game);
    return round.choices.findIndex((c) => sameAnswer(c, answer));
  }

  private everyoneAnswered(): boolean {
    const here = this.players.filter((p) => !this.isAway(p));
    return here.length > 0 && here.every((p) => p.choice !== null);
  }

  private join(key: string | null, typed: string) {
    if (key === null) throw new QuizProblem("This screen shows the game. Join with a phone.");
    const name = readName(typed);
    if (!name) throw new QuizProblem("Type your name first.");
    if (this.players.some((p) => p.key !== key && p.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new QuizProblem("Someone already has that name.");
    const now = this.tools.now();
    const me = this.players.find((p) => p.key === key);
    if (me) {
      me.name = name;
      return;
    }
    if (this.players.length >= MOST_PLAYERS) {
      const gone = this.players.filter((p) => now - p.seenAt > FREE_PLACE_AFTER_MS).sort((a, b) => a.seenAt - b.seenAt)[0];
      if (!gone) throw new QuizProblem(`This game is full. Up to ${MOST_PLAYERS} people can play.`);
      this.players = this.players.filter((p) => p !== gone);
    }
    const color = [0, 1, 2, 3, 4, 5].find((c) => !this.players.some((p) => p.color === c)) ?? 0;
    this.players.push({ key, name, color, score: 0, gained: 0, choice: null, seenAt: now });
  }

  private async start() {
    if (this.phase !== "lobby" && this.phase !== "end") return;
    if (this.players.length === 0) throw new QuizProblem("Someone has to join first.");
    this.phase = "loading";
    this.problem = "";
    if (this.game === "sound") this.setQuiet(true);
    const found = await this.tools.prepare(this.game).catch(() => []);
    if (this.over || this.phase !== "loading") return;
    if (found.length < MIN_ROUNDS) {
      this.phase = "lobby";
      this.setQuiet(false);
      this.problem = TOO_FEW[this.game];
      return;
    }
    this.id = this.tools.id();
    this.rounds = found.slice(0, ROUNDS);
    this.spare = found.slice(ROUNDS);
    this.index = 0;
    for (const p of this.players) p.score = 0;
    this.ask();
  }

  private ask() {
    const round = this.rounds[this.index];
    if (!round) return this.finish();
    for (const p of this.players) Object.assign(p, { choice: null, gained: 0 });
    this.phase = "question";
    this.startedAt = this.tools.now();
    this.endsAt = this.startedAt + QUESTION_MS;
    if (this.game === "sound") this.tools.hear(round);
  }

  /** The song goes on, since people like to hear it once they know. */
  private reveal() {
    this.phase = "answer";
    this.endsAt = this.tools.now() + REVEAL_MS;
    for (const p of this.players) p.score += p.gained;
  }

  private next() {
    this.index++;
    if (this.index >= this.rounds.length) this.finish();
    else this.ask();
  }

  private finish() {
    this.phase = "end";
    this.tools.hear(null);
    this.setQuiet(false);
  }

  private setQuiet(on: boolean) {
    if (on === this.isQuiet) return;
    this.isQuiet = on;
    this.tools.quiet(on);
  }
}
