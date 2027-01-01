/** Guess the song on a TV: the rules, with songs, sound and the clock made up. */
import { beforeEach, describe, expect, test } from "bun:test";
import { answerFor, ROUNDS } from "../src/lib/foryou/quiz";
import type { QuizRound } from "../src/lib/foryou/quizRounds";
import type { LocalTrack } from "../src/lib/local/types";
import { MOST_PLAYERS, NO_SCREEN_MS, type PartyGame, PartyQuiz, partyPoints, QUESTION_MS, readName, REVEAL_MS } from "../src/lib/quiz/party";

const track = (n: number): LocalTrack => ({ path: `C:/Music/${n}.mp3`, title: `Song ${n}`, artist: `Artist ${n}`, album: `Album ${n}`, durationMs: 200_000 });
/** The right answer is always the second one. */
const makeRound = (n: number, game: PartyGame): QuizRound => ({
  track: track(n),
  choices: [n + 100, n, n + 200, n + 300].map((x) => answerFor(track(x), game)),
  ...(game === "cover" ? { cover: `cover ${n}` } : { at: 0.3 }),
});
const RIGHT = 1;
const WRONG = 0;

let now = 0;
let ids = 0;
let heard: (string | null)[] = [];
let quiet: boolean[] = [];
let songs = 12;

const open = (game: PartyGame = "cover") =>
  new PartyQuiz(game, {
    prepare: async (g) => Array.from({ length: songs }, (_, i) => makeRound(i + 1, g)),
    hear: (round) => void heard.push(round && round.track.title),
    quiet: (on) => void quiet.push(on),
    now: () => now,
    id: () => `game ${++ids}`,
  });

beforeEach(() => {
  [now, ids, heard, quiet, songs] = [1_000_000, 0, [], [], 12];
});

/** Lets time pass while the TV and these phones keep asking. */
function pass(quiz: PartyQuiz, ms: number, ...phones: string[]) {
  for (let left = ms; left > 0; left -= 1000) {
    now += Math.min(1000, left);
    quiz.look(null, true);
    for (const phone of phones) quiz.look(phone, false);
  }
}
const answer = (quiz: PartyQuiz, who: string, choice: number, round = quiz.look(null, true).round) => quiz.act(who, { type: "answer", round, choice });
const scores = (quiz: PartyQuiz) => quiz.look(null, true).players.map((p) => p.score);

async function started(game: PartyGame = "cover", ...names: string[]) {
  const quiz = open(game);
  for (const name of names.length ? names : ["Ada", "Ben"]) await quiz.act(name, { type: "join", name });
  await quiz.act(null, { type: "start" });
  return quiz;
}

describe("points", () => {
  test("half for being right, half for being fast", () => {
    expect(partyPoints(0)).toBe(100);
    expect(partyPoints(QUESTION_MS / 2)).toBe(75);
    expect(partyPoints(QUESTION_MS)).toBe(50);
    expect(partyPoints(QUESTION_MS * 2)).toBe(50);
    expect(partyPoints(-10)).toBe(100);
  });

  test("a wrong answer gives none, and only the first one counts", async () => {
    const quiz = await started();
    await answer(quiz, "Ada", WRONG);
    await answer(quiz, "Ada", RIGHT);
    pass(quiz, 10_000, "Ada", "Ben");
    await answer(quiz, "Ben", RIGHT);
    expect(quiz.look(null, true).phase).toBe("answer");
    expect(scores(quiz)).toEqual([0, 75]);
  });
});

describe("what others can see", () => {
  test("the answers stay secret until the round is over", async () => {
    const quiz = await started();
    await answer(quiz, "Ada", RIGHT);
    const during = quiz.look("Ben", false);
    expect(during).toMatchObject({ phase: "question", round: 1, rounds: ROUNDS, right: null, you: 1, yourChoice: null });
    expect(during.players[0]).toMatchObject({ name: "Ada", answered: true, picked: null, gained: 0, score: 0 });
    expect(quiz.look("Ada", false).yourChoice).toBe(RIGHT);
    // Nothing that tells which file it is, or which one is right
    expect(JSON.stringify(during)).not.toContain("C:/");
    expect(during.choices[0]).toEqual({ label: "Album 101", detail: "Artist 101" });

    await answer(quiz, "Ben", WRONG);
    const after = quiz.look("Ben", false);
    expect(after).toMatchObject({ phase: "answer", right: RIGHT });
    expect(after.players.map((p) => [p.picked, p.gained])).toEqual([[RIGHT, 100], [WRONG, 0]]);
  });

  test("a screen that only shows the game isn't a player", async () => {
    const quiz = await started();
    expect(quiz.look(null, true).you).toBeNull();
    await expect(quiz.act(null, { type: "join", name: "TV" })).rejects.toThrow("Join with a phone");
    await answer(quiz, "a stranger", RIGHT);
    expect(quiz.look(null, true).players.every((p) => !p.answered)).toBe(true);
  });

  test("the cover of a song that's only heard stays hidden", async () => {
    const sound = await started("sound");
    expect(sound.coverRound(1)).toBeNull();
    await sound.act(null, { type: "next" });
    expect(sound.coverRound(1)?.track.title).toBe("Song 1");
    const cover = await started("cover");
    expect(cover.coverRound(1)?.cover).toBe("cover 1");
    // Not the ones to come
    expect(cover.coverRound(2)).toBeNull();
  });
});

describe("time", () => {
  test("a question ends when everyone answered, or when the time is up", async () => {
    const quiz = await started();
    pass(quiz, QUESTION_MS - 1000, "Ada", "Ben");
    expect(quiz.look(null, true)).toMatchObject({ phase: "question", leftMs: 1000 });
    pass(quiz, 1000, "Ada", "Ben");
    expect(quiz.look(null, true).phase).toBe("answer");
    pass(quiz, REVEAL_MS, "Ada", "Ben");
    expect(quiz.look(null, true)).toMatchObject({ phase: "question", round: 2 });
  });

  test("an answer that comes too late or was for another round doesn't count", async () => {
    const quiz = await started();
    pass(quiz, QUESTION_MS - 500, "Ada", "Ben");
    now += 501;
    await quiz.act("Ada", { type: "answer", round: 1, choice: RIGHT });
    pass(quiz, REVEAL_MS, "Ada", "Ben");
    expect(quiz.look(null, true)).toMatchObject({ phase: "question", round: 2 });
    await quiz.act("Ada", { type: "answer", round: 1, choice: RIGHT });
    await quiz.act("Ada", { type: "answer", round: 2, choice: 9 });
    expect(quiz.look("Ada", false).yourChoice).toBeNull();
    expect(scores(quiz)).toEqual([0, 0]);
  });

  test("nobody waits for a phone that's gone", async () => {
    const quiz = await started();
    pass(quiz, 9000, "Ada");
    expect(quiz.look(null, true).players.map((p) => p.away)).toEqual([false, true]);
    await answer(quiz, "Ada", RIGHT);
    expect(quiz.look(null, true).phase).toBe("answer");
  });

  test("a phone that wakes up with an answer is back in the game", async () => {
    const quiz = await started();
    await quiz.act("Ada", { type: "answer", round: 1, choice: WRONG });
    now += 9000;
    await quiz.act("Ben", { type: "answer", round: 1, choice: RIGHT });
    expect(quiz.look(null, true).players[1]).toMatchObject({ picked: RIGHT, gained: partyPoints(9000) });
  });

  test("ends when the TV is gone, and the music goes on", async () => {
    const quiz = await started("sound");
    for (let i = 0; i < 25; i++) {
      now += 1000;
      quiz.look("Ada", false);
    }
    expect(NO_SCREEN_MS).toBeLessThan(25_000);
    expect(quiz.over).toBe(true);
    expect(heard.at(-1)).toBeNull();
    expect(quiet).toEqual([true, false]);
  });
});

describe("players", () => {
  test("names are short, tidy and different", async () => {
    expect(readName("  Zoë \n  B ")).toBe("Zoë B");
    expect(readName("a".repeat(40))).toHaveLength(16);
    expect([...readName("👋".repeat(20))]).toHaveLength(16);
    const quiz = open();
    await quiz.act("1", { type: "join", name: "Ada" });
    await expect(quiz.act("2", { type: "join", name: " ADA " })).rejects.toThrow("already has that name");
    await expect(quiz.act("2", { type: "join", name: " \u200b\n" })).rejects.toThrow("Type your name");
    // Someone may change their own
    await quiz.act("1", { type: "join", name: "ada" });
    expect(quiz.look("1", false).players.map((p) => p.name)).toEqual(["ada"]);
  });

  test("six can play, and a place gets free when a phone was gone for long", async () => {
    const quiz = open();
    const phones = Array.from({ length: MOST_PLAYERS }, (_, i) => `p${i}`);
    for (const p of phones) await quiz.act(p, { type: "join", name: p });
    expect(new Set(quiz.look(null, true).players.map((p) => p.color)).size).toBe(MOST_PLAYERS);
    await expect(quiz.act("late", { type: "join", name: "Late" })).rejects.toThrow("full");
    pass(quiz, 31_000, ...phones.slice(1));
    await quiz.act("late", { type: "join", name: "Late" });
    const { players } = quiz.look(null, true);
    expect(players.map((p) => p.name)).toEqual(["p1", "p2", "p3", "p4", "p5", "Late"]);
    expect(new Set(players.map((p) => p.color)).size).toBe(MOST_PLAYERS);
    await quiz.act("p1", { type: "leave" });
    expect(quiz.look("p1", false).you).toBeNull();
  });

  test("a game needs someone to play", async () => {
    await expect(open().act(null, { type: "start" })).rejects.toThrow("Someone has to join");
  });
});

describe("a whole game", () => {
  test("has ten rounds, keeps the players and starts again from zero", async () => {
    const quiz = await started("cover");
    const first = quiz.look(null, true).id;
    for (let round = 1; round <= ROUNDS; round++) {
      expect(quiz.look(null, true)).toMatchObject({ phase: "question", round });
      await answer(quiz, "Ada", RIGHT);
      await answer(quiz, "Ben", round % 2 ? RIGHT : WRONG);
      await quiz.act(null, { type: "next" });
    }
    const end = quiz.look("Ben", false);
    expect(end).toMatchObject({ phase: "end", choices: [], right: null, leftMs: 0, yourChoice: null });
    expect(end.players.map((p) => p.score)).toEqual([1000, 500]);
    expect(end.players.every((p) => !p.answered)).toBe(true);

    await quiz.act(null, { type: "start" });
    const again = quiz.look(null, true);
    expect(again).toMatchObject({ phase: "question", round: 1 });
    expect(again.id).not.toBe(first);
    expect(again.players.map((p) => p.score)).toEqual([0, 0]);
    // Covers are quiet, so the music plays on
    expect(quiet).toEqual([]);
  });

  test("says why it can't start with too few songs", async () => {
    songs = 3;
    const quiz = await started("cover");
    expect(quiz.look(null, true)).toMatchObject({ phase: "lobby" });
    expect(quiz.look(null, true).problem).toContain("different albums");
    const sound = await started("sound");
    expect(sound.look(null, true).problem).toContain("couldn't open enough songs");
    expect(quiet).toEqual([true, false]);
    // Choosing another game clears it
    await sound.act(null, { type: "open", game: "cover" });
    expect(sound.look(null, true)).toMatchObject({ phase: "lobby", game: "cover", problem: "" });
  });

  test("can't be changed while it runs, but it can be ended", async () => {
    const quiz = await started("sound");
    await expect(quiz.act(null, { type: "open", game: "cover" })).rejects.toThrow("A game is running");
    await quiz.act(null, { type: "close" });
    expect(quiz.over).toBe(true);
    expect(heard).toEqual(["Song 1", null]);
    expect(quiet).toEqual([true, false]);
  });

  test("a song that can't be played makes room for a spare one, with a fresh clock", async () => {
    songs = 11;
    const quiz = await started("sound");
    now += 5000;
    quiz.songFailed(makeRound(1, "sound"));
    // Another object, such as from the last question, changes nothing
    expect(heard).toEqual(["Song 1"]);
    const rounds = (quiz as unknown as { rounds: QuizRound[] }).rounds;
    await answer(quiz, "Ada", RIGHT);
    quiz.songFailed(rounds[0]);
    expect(heard).toEqual(["Song 1", "Song 11"]);
    expect(quiz.look("Ada", false)).toMatchObject({ round: 1, rounds: 10, leftMs: QUESTION_MS, yourChoice: null });
    // No spare ones left, so the game gets shorter
    quiz.songFailed(rounds[0]);
    expect(quiz.look(null, true)).toMatchObject({ round: 1, rounds: 9 });
    expect(heard.at(-1)).toBe("Song 2");
  });

  test("closing while it looks for songs doesn't start it", async () => {
    const quiz = open("sound");
    await quiz.act("Ada", { type: "join", name: "Ada" });
    const starting = quiz.act(null, { type: "start" });
    expect(quiz.look(null, true).phase).toBe("loading");
    await quiz.act(null, { type: "close" });
    await starting;
    expect(heard).toEqual([null]);
    expect(quiet).toEqual([true, false]);
  });
});
