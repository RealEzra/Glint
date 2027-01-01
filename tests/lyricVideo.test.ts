import { expect, test } from "bun:test";
import { cardFileName, fitText } from "../src/lib/lyrics/lyricCard";
import { planVideo } from "../src/lib/lyrics/lyricVideo";
import type { TimelineItem } from "../src/lib/lyrics/timeline";
import { writeMp4 } from "../src/lib/video/mp4";

const item = (timeMs: number, ms: number, text = "Hold on to me"): TimelineItem => ({ kind: "lyric", timeMs, endMs: timeMs + ms, text });

test("a lyric video takes 10 to 15 seconds, however long the lines are", () => {
  expect(planVideo([item(60_000, 1000)]).lengthMs).toBe(10_000);
  expect(planVideo([item(0, 3000), item(3000, 3000), item(6000, 3000)]).lengthMs).toBe(12_100);
  expect(planVideo([0, 1, 2, 3].map((i) => item(i * 7000, 7000))).lengthMs).toBe(15_000);
});

test("the lines follow each other, also when they're from different parts of the song", () => {
  const { lines, lengthMs } = planVideo([item(10_000, 3000), item(90_000, 6000, "Let  go")]);
  expect(lines[1].letters.map((l) => l.char).join("")).toBe("Letgo");
  const all = lines.flatMap((l) => l.letters);
  for (let i = 1; i < all.length; i++) expect(all[i].startMs).toBeGreaterThanOrEqual(all[i - 1].startMs);
  expect(all[0].startMs).toBeGreaterThan(1000);
  expect(lines[1].letters[0].startMs - lines[0].letters[0].startMs).toBeCloseTo(3000, 0);
  expect(all[all.length - 1].endMs).toBeLessThan(lengthMs - 1500);
});

test("words light up when the file says so", () => {
  const words = [{ timeMs: 1000, text: "Hold " }, { timeMs: 4000, text: "on" }];
  const [{ letters }] = planVideo([{ ...item(1000, 6000, "Hold on"), words }]).lines;
  expect(letters[4].startMs - letters[0].startMs).toBeCloseTo(3000 * 1.15, -1);
});

test("no word is left alone on the last row", () => {
  const measure = (text: string, size: number) => text.length * size;
  const box = { top: 0, bottom: 1000, width: 230, largest: 10, smallest: 10 };
  const rows = (balanced: boolean) => fitText(["Never let the summer go"], measure, { ...box, width: 210, balanced }).rows.map((r) => r.text);
  expect(rows(false)).toEqual(["Never let the summer", "go"]);
  expect(rows(true)).toEqual(["Never let the", "summer go"]);
  expect(fitText(["Never let the summer go"], measure, { ...box, balanced: true }).rows.length).toBe(1);
  expect(cardFileName("Hold On", "mp4")).toBe("hold_on_lyrics.mp4");
});

/** The boxes of an MP4 file by name, with where their contents start. */
function boxes(file: Uint8Array, from = 0, to = file.length): Record<string, { at: number; size: number; inside: DataView }> {
  const view = new DataView(file.buffer, file.byteOffset);
  const found: ReturnType<typeof boxes> = {};
  for (let at = from; at < to; ) {
    const size = view.getUint32(at);
    const name = String.fromCharCode(...file.subarray(at + 4, at + 8));
    found[name] = { at: at + 8, size: size - 8, inside: new DataView(file.buffer, file.byteOffset + at + 8, size - 8) };
    if (["moov", "trak", "mdia", "minf", "stbl", "edts"].includes(name)) Object.assign(found, boxes(file, at + 8, at + size));
    at += size;
  }
  return found;
}

const sample = (frame: number, byte: number, key = false) => ({ frame, key, data: new Uint8Array(3 + byte).fill(byte) });
const track = { width: 1080, height: 1920, fps: 30, description: new Uint8Array([1, 100, 0, 40]) };

test("the MP4 file says where each picture is", () => {
  const samples = [sample(0, 7, true), sample(1, 8), sample(2, 9, true)];
  const file = writeMp4({ ...track, samples, colors: { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false } });
  const found = boxes(file);
  expect(Object.keys(found).slice(0, 2)).toEqual(["ftyp", "moov"]);
  expect(found.stco.inside.getUint32(8)).toBe(found.mdat.at);
  expect(file[found.mdat.at]).toBe(7);
  expect([0, 1, 2].map((i) => found.stsz.inside.getUint32(12 + i * 4))).toEqual([10, 11, 12]);
  expect([found.stss.inside.getUint32(4), found.stss.inside.getUint32(8), found.stss.inside.getUint32(12)]).toEqual([2, 1, 3]);
  // Three pictures at 30 a second
  expect(found.mdhd.inside.getUint32(16) / found.mdhd.inside.getUint32(12)).toBeCloseTo(0.1);
  expect(new TextDecoder("latin1").decode(file)).toContain("colrnclx");
  expect(found.ctts).toBeUndefined();
});

test("pictures that are sent in another order are still shown in the right one", () => {
  const found = boxes(writeMp4({ ...track, samples: [sample(0, 1, true), sample(2, 1), sample(1, 1), sample(3, 1)] }));
  const wait = found.elst.inside.getUint32(12);
  const shown = [0, 1, 2, 3].map((i) => (i * 512 + found.ctts.inside.getUint32(12 + i * 8) - wait) / 512);
  expect(shown).toEqual([0, 2, 1, 3]);
});

test("sound has a track of its own, and takes turns with the pictures each second", () => {
  const samples = Array.from({ length: 60 }, (_, i) => sample(i, 1, i === 0));
  const sound = { rate: 48_000, channels: 2, bitrate: 192_000, description: new Uint8Array([0x11, 0x90]), samples: Array.from({ length: 94 }, () => new Uint8Array(5).fill(200)) };
  const file = writeMp4({ ...track, samples, sound });
  const { moov, mdat } = boxes(file);
  const traks: number[] = [];
  const view = new DataView(file.buffer);
  for (let at = moov.at; at < moov.at + moov.size; at += view.getUint32(at)) if (String.fromCharCode(...file.subarray(at + 4, at + 8)) === "trak") traks.push(at);
  expect(traks).toHaveLength(2);
  const heard = boxes(file, traks[1], traks[1] + view.getUint32(traks[1]));
  const seen = boxes(file, traks[0], traks[0] + view.getUint32(traks[0]));
  // 30 pictures of 4 bytes, then the first second of sound
  expect([seen.stco.inside.getUint32(4), seen.stco.inside.getUint32(8)]).toEqual([2, mdat.at]);
  expect(heard.stco.inside.getUint32(8)).toBe(mdat.at + 120);
  expect(file[heard.stco.inside.getUint32(8)]).toBe(200);
  expect(file[seen.stco.inside.getUint32(12)]).toBe(1);
  expect(heard.mdhd.inside.getUint32(16) / heard.mdhd.inside.getUint32(12)).toBeCloseTo(2, 1);
  expect(heard.stsz.inside.getUint32(8)).toBe(94);
  // Every sample is in a chunk
  const perChunk = [heard.stsc.inside.getUint32(12), heard.stsc.inside.getUint32(4) > 1 ? heard.stsc.inside.getUint32(24) : heard.stsc.inside.getUint32(12)];
  expect(perChunk[0] + perChunk[1]).toBe(94);
  expect(mdat.size).toBe(60 * 4 + 94 * 5);
});
