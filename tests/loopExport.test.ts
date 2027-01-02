import { expect, test } from "bun:test";
import type { KeptLoop } from "../src/lib/studio/loopBook";
import { beatsOf } from "../src/lib/studio/loopExport";
import { midiFile, TICKS } from "../src/lib/studio/midiFile";
import { peakOf, toWav } from "../src/lib/studio/wav";

const note = (n: number, at: number, length: number, strength = 0.5) => ({ sound: { note: n, voice: "piano" as const, cents: 0, strength }, at, length });
const loop = (beats: number, events: KeptLoop["events"]): KeptLoop => ({ beats, muted: false, events });

test("a file is as long as it takes until all loops begin again, with a limit", () => {
  const bars = (...all: number[]) => beatsOf(all.map((b) => ({ beats: b * 4 })));
  expect(bars(1)).toEqual({ beats: 4, cut: false });
  expect(bars(1, 2, 8, 4)).toEqual({ beats: 32, cut: false });
  expect(bars(3, 4)).toEqual({ beats: 48, cut: false });
  expect(bars(3, 5, 7)).toEqual({ beats: 256, cut: true });
});

test("a WAV file says what's in it, and too loud samples are cut", () => {
  const wav = toWav([Float32Array.of(0, 0.5, -2), Float32Array.of(1, -1, 0)], 48_000);
  const view = new DataView(wav);
  expect(wav.byteLength).toBe(44 + 12);
  expect([view.getUint32(4, true), view.getUint16(22, true), view.getUint32(24, true), view.getUint32(28, true), view.getUint16(34, true), view.getUint32(40, true)]).toEqual([48, 2, 48_000, 192_000, 16, 12]);
  expect([...new Int16Array(wav, 44)]).toEqual([0, 32767, 16384, -32767, -32767, 0]);
  expect(peakOf([Float32Array.of(0.2, -0.7), Float32Array.of(0.1)])).toBeCloseTo(0.7);
});

/** Reads the file back: each track's notes, its name, and how long it is. */
function read(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer);
  const text = (at: number, n: number) => new TextDecoder().decode(bytes.subarray(at, at + n));
  expect(text(0, 4)).toBe("MThd");
  const tracks = [];
  for (let at = 14; at < bytes.length; ) {
    expect(text(at, 4)).toBe("MTrk");
    const end = at + 8 + view.getUint32(at + 4);
    let p = at + 8;
    const number = () => {
      let n = 0;
      for (;;) {
        const b = bytes[p++];
        n = (n << 7) | (b & 0x7f);
        if (b < 0x80) return n;
      }
    };
    const track = { name: "", tempo: 0, length: 0, notes: [] as { channel: number; key: number; loud: number; from: number; to: number }[] };
    let now = 0;
    while (p < end) {
      now += number();
      const status = bytes[p++];
      if (status === 0xff) {
        const kind = bytes[p++];
        const size = number();
        if (kind === 3) track.name = text(p, size);
        if (kind === 0x51) track.tempo = (bytes[p] << 16) | (bytes[p + 1] << 8) | bytes[p + 2];
        p += size;
        continue;
      }
      const [channel, key, loud] = [status & 15, bytes[p++], bytes[p++]];
      if (status >> 4 === 9) track.notes.push({ channel, key, loud, from: now, to: -1 });
      else track.notes.findLast((n) => n.channel === channel && n.key === key && n.to < 0)!.to = now;
    }
    track.length = now;
    tracks.push(track);
    at = end;
  }
  return { format: view.getUint16(8), count: view.getUint16(10), ticks: view.getUint16(12), tracks };
}

test("a MIDI file has the same notes when it's read back", () => {
  const first = loop(4, [note(60, 0.02, 1, 1), note(64, 3.5, 2), { sound: { drum: "kick" }, at: 2, length: 0 }]);
  const second = loop(8, [{ sound: { drum: "cowbell", strength: 0.1 }, at: 1.083, length: 0, exact: true }]);
  const file = read(midiFile([{ loop: first, name: "Loop 1" }, { loop: second, name: "Loop 4" }], { bpm: 120, tidy: true, beats: 8 }));
  expect(file).toMatchObject({ format: 1, count: 3, ticks: TICKS });
  expect(file.tracks.map((t) => [t.name, t.length])).toEqual([["", 0], ["Loop 1", 8 * TICKS], ["Loop 4", 8 * TICKS]]);
  expect(file.tracks[0].tempo).toBe(500_000);
  const [, one, two] = file.tracks;
  // Tidied, twice, and the last note ends with the file
  expect(one.notes.filter((n) => n.key === 60)).toEqual([0, 4].map((b) => ({ channel: 0, key: 60, loud: 127, from: b * TICKS, to: (b + 1) * TICKS })));
  expect(one.notes.filter((n) => n.key === 64).map((n) => [n.from / TICKS, n.to / TICKS])).toEqual([[3.5, 5.5], [7.5, 8]]);
  expect(one.notes.filter((n) => n.channel === 9).map((n) => n.key)).toEqual([36, 36]);
  expect(two.notes).toEqual([{ channel: 9, key: 56, loud: 13, from: 520, to: 580 }]);
});

test("a key that's hit again while it's held ends first", () => {
  const { tracks } = read(midiFile([{ loop: loop(4, [note(60, 0, 3), note(60, 1, 1)]), name: "x" }], { bpm: 90, tidy: false, beats: 4 }));
  expect(tracks[1].notes.map((n) => [n.from / TICKS, n.to / TICKS])).toEqual([[0, 1], [1, 2]]);
});
