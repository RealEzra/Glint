import { expect, test } from "bun:test";
import { seeded } from "@/lib/foryou/random";
import { catchRounds, caughtPart, CHOICES, isMissing, NEW_CATCH, passCatch, pickWord } from "@/lib/lyrics/catchWord";
import { plainWords } from "@/lib/lyrics/findWords";

const texts = ["Turn the silver dial up, slowly", "Breathe", "♪", "We were driving (never talking) home", "Every window was a mirror", "London sleeps while we are burning", "Somebody said “tomorrow”", "Turn the silver dial down again", "And nothing here is over"];
const lines = texts.map((text, i) => ({ timeMs: 1000 + i * 4000, text }));
const rounds = catchRounds(lines, 60_000, seeded(4));

test("each line loses one word, and nothing else of it", () => {
  // "Breathe" alone would only be a guess
  expect(rounds.map((r) => r.before + r.word + r.after)).toEqual(texts.filter((t) => t !== "♪" && t !== "Breathe"));
  for (const { word, choices, right } of rounds) {
    expect(new Set(choices.map(plainWords)).size).toBe(CHOICES);
    expect(plainWords(choices[right])).toBe(plainWords(word));
    expect(word).toMatch(/^[\p{L}\p{N}].*[\p{L}\p{N}]$/su);
  }
});

test("the other words aren't in the line, and a capital letter gives nothing away", () => {
  for (let seed = 0; seed < 60; seed++) {
    for (const { before, word, after, choices, right } of catchRounds(lines, 60_000, seeded(seed))) {
      const here = plainWords(before + word + after).split(" ");
      choices.forEach((c, i) => i !== right && expect(here).not.toContain(plainWords(c)));
      for (const c of choices) expect(c).toBe(c.toLowerCase());
    }
  }
});

test("the voice is gone from the word on, until it's found", () => {
  const { muteMs, timeMs, untilMs, right } = rounds[0];
  expect(muteMs).toBeGreaterThanOrEqual(timeMs - 100);
  expect([muteMs - 1, muteMs, untilMs - 1, untilMs].map((at) => isMissing(rounds, NEW_CATCH, at))).toEqual([false, true, true, false]);
  expect(isMissing(rounds, pickWord(rounds, NEW_CATCH, right, 0), muteMs + 10)).toBe(false);
});

test("with the word's own time, it's gone just before it", () => {
  const timed = lines.map((l) => ({ ...l, words: l.text.split(/(?<=\s)/).map((text, i) => ({ text, timeMs: l.timeMs + i * 300 })) }));
  for (const r of catchRounds(timed, 60_000, seeded(2))) expect((r.muteMs + 90 - r.timeMs) % 300).toBe(0);
});

test("found words count with the first try only, and the streak ends with a wrong one", () => {
  const right = pickWord(rounds, NEW_CATCH, rounds[0].right, 500);
  expect(right).toMatchObject({ caught: 1, streak: 1, foundAt: 500 });
  // Found early, it stays until the singer is there
  expect(passCatch(rounds, right, rounds[0].timeMs - 1).round).toBe(0);
  const second = passCatch(rounds, right, rounds[0].timeMs + 700);
  expect(second).toMatchObject({ round: 1, streak: 1, foundAt: null });
  const no = pickWord(rounds, second, (rounds[1].right + 1) % CHOICES, rounds[1].timeMs);
  expect(no).toMatchObject({ streak: 0, caught: 1, foundAt: null });
  expect(pickWord(rounds, no, no.wrong[0], rounds[1].timeMs)).toBe(no);
  expect(pickWord(rounds, no, rounds[1].right, rounds[1].timeMs)).toMatchObject({ caught: 1, streak: 0, bestStreak: 1, foundAt: rounds[1].timeMs });
});

test("lines that pass are lost, and the song ends the game", () => {
  const right = pickWord(rounds, NEW_CATCH, rounds[0].right, 500);
  expect(passCatch(rounds, right, rounds[2].timeMs)).toMatchObject({ round: 2, streak: 0, bestStreak: 1 });
  const over = passCatch(rounds, right, Infinity);
  expect(over.round).toBe(rounds.length);
  expect(caughtPart(rounds, over)).toBe(Math.floor(100 / rounds.length));
  expect(isMissing(rounds, over, 1e9)).toBe(false);
});

test("songs with few words have no game", () => {
  expect(catchRounds([{ timeMs: 0, text: "La la la la" }, { timeMs: 4000, text: "La la la" }], 20_000, seeded(1))).toEqual([]);
});
