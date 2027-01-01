import { expect, test } from "bun:test";
import type { ListeningRecord } from "../src/lib/history/types";
import { rightOnTime, rowNote, songNote } from "../src/lib/party/songNote";

const song = { id: "s1", title: "Golden Hour", artist: "Solstice Club" };
const at = (year: number, month: number, day: number, hour = 12) => new Date(year, month - 1, day, hour);
const play = (when: Date, name = song.title, artist = song.artist) => ({ trackId: name, name, artist, playedAt: when.getTime() }) as ListeningRecord;
const today = at(2027, 3, 14);

test("remembers the first time and the last time", () => {
  expect(songNote([play(at(2026, 3, 14)), play(at(2027, 3, 1))], song, today)).toBe("You first played this a year ago today");
  expect(songNote([play(at(2024, 3, 14, 23))], song, today)).toBe("You first played this 3 years ago today");
  expect(songNote([play(at(2025, 6, 2))], song, today)).toBe(`Last played in ${at(2025, 6, 2).toLocaleDateString(undefined, { month: "long", year: "numeric" })}`);
});

test("most songs get no line", () => {
  expect(songNote([], song, today)).toBeNull();
  expect(songNote([play(at(2027, 3, 1))], song, today)).toBeNull();
  // The same day, but not the first time
  expect(songNote([play(at(2025, 1, 5)), play(at(2026, 3, 14)), play(at(2027, 2, 1))], song, today)).toBeNull();
  expect(songNote([play(at(2026, 3, 14), "Another song")], song, today)).toBeNull();
});

test("a song named after now is right on time", () => {
  const friday = at(2027, 9, 24, 15);
  const yes: [string, Date][] = [["Friday I'm in Love", friday], ["September", friday], ["3 PM", friday], ["Saturdays", at(2027, 9, 25)], ["Midnight City", at(2027, 9, 25, 0)], ["12 A.M.", at(2027, 9, 25, 0)], ["10:35 pm (Extended)", at(2027, 9, 25, 22)]];
  for (const [title, now] of yes) expect([title, rightOnTime(title, now)]).toEqual([title, true]);
  const no: [string, Date][] = [["Friday I'm in Love", at(2027, 9, 25)], ["Midnight City", friday], ["3 AM", friday], ["March of the Pigs", at(2027, 3, 1)], ["Maybe", at(2027, 5, 1)], ["May I", at(2027, 5, 1)], ["Oh, What a Night (September 1963)", friday], ["Song 3", friday], ["15 pm", friday]];
  for (const [title, now] of no) expect([title, rightOnTime(title, now)]).toEqual([title, false]);
});

test("a song on repeat gets its line at the fifth play", () => {
  const plays = (n: number) => [play(at(2027, 1, 1), "Another song"), ...Array.from({ length: n }, () => play(today))];
  expect([4, 5, 6, 10].map((n) => rowNote(plays(n), song))).toEqual([null, "5 times in a row. It's that good.", null, "10 times in a row. It's that good."]);
  expect(rowNote([...plays(5), play(today, "Another song")], song)).toBeNull();
  expect(rowNote([], song)).toBeNull();
});
