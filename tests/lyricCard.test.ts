import { expect, test } from "bun:test";
import { cardFileName, fitText } from "../src/lib/lyrics/lyricCard";

// Every character is half as wide as the font is tall
const measure = (text: string, size: number) => (Array.from(text).length * size) / 2;

test("short lyrics keep their size, and long ones shrink to stay on the card", () => {
  expect(fitText(["Hello there", "Again"], measure)).toEqual({ size: 48, rows: [{ text: "Hello there", y: 370, line: 0 }, { text: "Again", y: 452, line: 1 }] });
  const long = Array.from({ length: 4 }, () => "a line that goes on for much longer than most lines in any song do, and then some more words");
  const card = fitText(long, measure);
  expect(card.size).toBeLessThan(48);
  expect(card.rows.at(-1)!.y).toBeLessThanOrEqual(886);
  for (const { text } of card.rows) expect(measure(text, card.size)).toBeLessThanOrEqual(824);
  expect(card.rows.map((r) => r.text).join(" ")).toBe(long.join(" "));
});

test("lines without spaces break too", () => {
  const line = "夜".repeat(80);
  const { size, rows } = fitText([line], measure);
  expect(rows.length).toBeGreaterThan(1);
  for (const { text } of rows) expect(measure(text, size)).toBeLessThanOrEqual(824);
  expect(rows.map((r) => r.text).join("")).toBe(line);
});

test("the file is named after the song in any alphabet", () => {
  expect(cardFileName("Don't Stop (Live)")).toBe("don_t_stop_live_lyrics.png");
  expect(cardFileName("夜に駆ける")).toBe("夜に駆ける_lyrics.png");
  expect(cardFileName("Группа крови")).toBe("группа_крови_lyrics.png");
  expect(cardFileName("???")).toBe("lyric_card.png");
});
