import { expect, test } from "bun:test";
import { chooseHits, findAnswer, hitPart, splitLine } from "../src/lib/lyrics/answer";
import type { SongWords } from "../src/lib/lyrics/findWords";

const song = (title: string, lines: string[], timed = true): SongWords => ({ key: title, title, artist: "A", durationMs: 60_000, lines, times: timed ? lines.map((_, i) => i * 4000) : null });
const answer = (typed: string, songs: SongWords[], counts: (s: SongWords) => boolean = () => true) => findAnswer(typed, songs, counts, async () => {}, () => false);
const told = (parts: Awaited<ReturnType<typeof answer>>) => parts?.map((p) => [p.text, p.hits.map((h) => h.song.title).join()]);

const songs = [
  song("Home", ["The lights go down", "I'm on my way home", "on my way"]),
  song("Rain", ["Standing in the rain, all night long", "In the rain"]),
  song("Lost", ["Where are you?", "Where are"]),
  song("Silent", ["on my way home in the rain"], false),
];

test("says a sentence with as few lines as it can, and shows what nobody sings", async () => {
  expect(told(await answer("Where are you? On my way home, in the rain!", songs))).toEqual([["Where are you", "Lost"], ["On my way home", "Home"], ["in the rain", "Rain"]]);
  expect(told(await answer("My purple xylophone in the rain", songs))).toEqual([["My purple xylophone", ""], ["in the rain", "Rain"]]);
  expect(await answer("  ?! ", songs)).toEqual([]);
  expect(told(await answer("in the rain", songs, (s) => s.title !== "Rain"))).toEqual([["in the rain", ""]]);
  expect(await findAnswer("rain", Array(200).fill(songs[1]), () => true, async () => {}, () => true)).toBeNull();
});

test("takes the line that says little else, and words across two lines", async () => {
  const rain = (await answer("in the rain", songs))![0].hits[0];
  expect([rain.from, rain.to, rain.share]).toEqual([1, 1, 1]);
  const across = (await answer("go down I'm on my", songs))![0].hits[0];
  expect([across.from, across.to]).toEqual([0, 1]);
  // A lone small word would bring a line about something else
  expect(told(await answer("the", songs))).toEqual([["the", ""]]);
  expect(told(await answer("駅で夜を", [song("夜", ["今夜は眠れない", "長い夜を歩く"])]))?.at(-1)).toEqual(["夜を", "夜"]);
});

test("doesn't take the same song twice while there are others", async () => {
  const two = ["A", "B"].map((t) => song(t, ["come back", "stay here"]));
  const parts = (await answer("stay here come back", two))!;
  for (const random of [() => 0, () => 0.99]) {
    const [a, b] = chooseHits(parts, random).map((n, i) => parts[i].hits[n!].song.title);
    expect(a).not.toBe(b);
  }
  expect(chooseHits([{ text: "x", hits: [] }], () => 0)).toEqual([null]);
});

test("plays the line and not the next one", () => {
  const part = hitPart({ song: songs[0], from: 1, to: 1, share: 1 }, 60_000, 0)!;
  expect(part.startMs).toBeLessThanOrEqual(4000);
  expect(part.startMs).toBeGreaterThan(3000);
  expect(part.startMs + part.lengthMs).toBeLessThan(8000);
});

test("marks the words in their line", () => {
  expect(splitLine("Well, I'm on my way home!", "im on MY way")).toEqual(["Well, ", "I'm on my way", " home!"]);
  expect(splitLine("Nothing", "else")).toEqual(["", "Nothing", ""]);
});
