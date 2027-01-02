import { describe, expect, test } from "bun:test";
import { accuracy, charsBehind, composed, endsWithSong, hasOwnKeyboard, keepBest, mayType, NEW_GAME, originalBehind, passTime, readBests, typedPart, typeLines, typeText } from "@/lib/lyrics/typeAlong";

const lines = typeLines([
  { timeMs: 1000, text: "Don’t stop, café!" },
  { timeMs: 5000, text: "♪" },
  { timeMs: 6000, text: "Turn the dial up" },
  { timeMs: 9000, text: "Breathe" },
], 15_000);

describe("typing along", () => {
  test("only what's sung has to be typed, without case, accents and punctuation", () => {
    expect(lines.map((l) => l.letters.map((x) => x.key).join(""))).toEqual(["dontstopcafe", "turnthedialup", "breathe"]);
    expect(lines[0].letters.map((l) => l.word).join("")).toBe("000011112222");
    expect(typeText(lines, NEW_GAME, "Don't STOP cafe", 1000)).toMatchObject({ line: 1, at: 0, done: 1, streak: 1, wrong: 0, hits: 12 });
    expect(typeText(lines, NEW_GAME, "dontstopcafé", 1000).line).toBe(1);
  });

  test("a wrong letter counts as one and doesn't move on", () => {
    const game = typeText(lines, NEW_GAME, "dxon", 1000);
    expect(game).toMatchObject({ at: 3, hits: 3, wrong: 1 });
    expect(accuracy(game)).toBe(75);
  });

  test("lines without any wrong key are counted until the first mistake", () => {
    const first = typeText(lines, NEW_GAME, "dont stop cafe", 1000);
    expect(first.clean).toBe(1);
    const slip = typeText(lines, first, "x", 6000);
    expect(slip).toMatchObject({ clean: 0, streak: 1 });
    // The line with the mistake doesn't count either, although it's whole
    expect(typeText(lines, slip, "turn the dial up", 6000)).toMatchObject({ clean: 0, streak: 2 });
    expect(typeText(lines, first, "turn the dial up", 6000).clean).toBe(2);
    expect(passTime(lines, first, 12_000).clean).toBe(0);
  });

  test("a space gives up on a word, and the line isn't whole then", () => {
    const skipped = typeText(lines, NEW_GAME, "do ", 1000);
    expect(skipped).toMatchObject({ at: 4, skipped: true });
    expect(typeText(lines, skipped, " stop cafe", 1000)).toMatchObject({ line: 1, done: 0, streak: 0 });
  });

  test("a phone keyboard's word counts letter by letter, and only once", () => {
    expect([composed("", "d"), composed("d", "don"), composed("don", "don")]).toEqual(["d", "on", ""]);
    // It corrected the word at the end
    expect(composed("dnt", "don't")).toBe("");
    expect(composed("", "one key")).toBe("one key");
  });

  test("a song that blends into the next one still ends the game with a result", () => {
    expect(endsWithSong(lines, 9500, 15_000)).toBe(true);
    expect(endsWithSong(lines, 2500, 15_000)).toBe(true);
    expect(endsWithSong(lines, 2500, 200_000)).toBe(false);
    expect(passTime(lines, NEW_GAME, Infinity).line).toBe(lines.length);
  });

  test("nobody gets more than one line ahead", () => {
    const first = typeText(lines, NEW_GAME, "dont stop cafe", 0);
    expect(mayType(lines, first, 999)).toBe(false);
    expect(typeText(lines, first, "turn", 999)).toBe(first);
    expect(typeText(lines, first, "turn", 1000).at).toBe(4);
  });

  test("lines pass with the song, and the last one before the next song", () => {
    expect(passTime(lines, NEW_GAME, lines[0].untilMs - 1)).toBe(NEW_GAME);
    expect(passTime(lines, { ...NEW_GAME, streak: 3 }, lines[0].untilMs)).toMatchObject({ line: 1, streak: 0 });
    expect(lines[0].untilMs).toBe(7500);
    expect(passTime(lines, NEW_GAME, 14_300).line).toBe(3);
    expect(typeText(lines, { ...NEW_GAME, line: 3 }, "more", 14_400).wrong).toBe(0);
  });

  test("only the whole song is 100", () => {
    let game = typeText(lines, NEW_GAME, "dont stop cafe", 9000);
    expect(typedPart(lines, game)).toBe(37);
    game = typeText(lines, game, "turn the dial up breathe", 9000);
    expect(game).toMatchObject({ line: 3, bestStreak: 3 });
    expect(typedPart(lines, game)).toBe(100);
  });

  test("what needn't be typed goes with the letter before it", () => {
    expect(charsBehind(lines[0], 0)).toBe(0);
    expect(charsBehind(lines[0], 3)).toBe(4);
    expect(charsBehind(lines[0], 12)).toBe(17);
  });

  test("other languages can be typed too", () => {
    const [line] = typeLines([{ timeMs: 0, text: "夜の海" }], 9000);
    expect(typeText([line], NEW_GAME, "夜の海", 0).done).toBe(1);
  });

  test("the best result stays, and broken ones are left out", () => {
    expect(readBests({ a: 50, b: "x", c: 101 })).toEqual({ a: 50 });
    expect(readBests(null)).toEqual({});
    expect(keepBest({ a: 50, b: 20 }, "a", 40)).toEqual({ a: 50, b: 20 });
    expect(Object.keys(keepBest({ a: 50, b: 20 }, "a", 60))).toEqual(["b", "a"]);
    const many = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`s${i}`, 1]));
    expect(Object.keys(keepBest(many, "new", 5))).toHaveLength(300);
  });
});

test("letters that other keyboards don't have can be typed the usual way, or as they are", () => {
  const at = (text: string) => typeLines([{ timeMs: 0, text }, { timeMs: 9000, text: "next one" }], 20_000);
  for (const [line, typed] of [["Große Straße", "grosse strasse"], ["smørrebrød æble", "smorrebrod aeble"], ["Łódź", "lodz"], ["ışık Þú", "isik thu"]]) {
    for (const way of [typed, line]) expect(typeText(at(line), NEW_GAME, way, 100)).toMatchObject({ done: 1, wrong: 0 });
  }
});

describe("the original above its Latin letters", () => {
  const behind = (original: string, latin: string, at: number) => Array.from(original).slice(0, originalBehind(Array.from(original), typeLines([{ timeMs: 0, text: latin }], 5000)[0], at)).join("");

  test("goes word by word where the words are the same", () => {
    expect(behind("Я иду домой", "Ya idu domoy", 2)).toBe("Я ");
    expect(behind("Я иду домой", "Ya idu domoy", 3)).toBe("Я и");
    expect(behind("Я иду домой", "Ya idu domoy", 10)).toBe("Я иду домой");
  });

  test("and by how much is typed where there are no spaces", () => {
    expect(behind("夜に駆ける", "yoru ni kakeru", 0)).toBe("");
    expect(behind("夜に駆ける", "yoru ni kakeru", 6)).toBe("夜に");
    expect(behind("夜に駆ける", "yoru ni kakeru", 12)).toBe("夜に駆ける");
  });

  test("people with such a language keep their own keyboard at first", () => {
    expect(hasOwnKeyboard(["en-US", "ja"])).toBe(true);
    expect(hasOwnKeyboard(["en-US", "de-DE"])).toBe(false);
  });
});
