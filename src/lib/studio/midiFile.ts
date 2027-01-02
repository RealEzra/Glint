/** Writes loops as a MIDI file, which every music program can open and change. */
import type { KeptLoop } from "@/lib/studio/loopBook";
import type { Drum } from "@/lib/studio/instrument";
import { eventsBetween } from "@/lib/studio/loopStation";

export const TICKS = 480;
/** General MIDI gives each drum a key on channel 10. */
export const DRUM_KEYS: Record<Drum, number> = { kick: 36, rim: 37, snare: 38, clap: 39, hat: 42, tom: 45, open: 46, cowbell: 56 };
const DRUM_TICKS = TICKS / 8;
const DRUM_LOUD = 0.8;

/** Seven bits at a time, and all but the last one say that more follows. */
function varied(n: number): number[] {
  const bytes = [n & 0x7f];
  while ((n >>= 7) > 0) bytes.unshift((n & 0x7f) | 0x80);
  return bytes;
}
const number = (n: number, bytes: number) => Array.from({ length: bytes }, (_, i) => (n >>> ((bytes - 1 - i) * 8)) & 0xff);
const text = (s: string) => [...new TextEncoder().encode(s)];
const chunk = (kind: string, data: number[]) => [...text(kind), ...number(data.length, 4), ...data];
const named = (name: string) => [0, 0xff, 0x03, ...varied(text(name).length), ...text(name)];
const ended = (wait: number) => [...varied(wait), 0xff, 0x2f, 0];

function track(loop: KeptLoop, name: string, channel: number, beats: number, tidy: boolean): number[] {
  const end = beats * TICKS;
  const notes = eventsBetween({ ...loop, state: "playing", start: 0 }, 0, beats, tidy).map(({ event: { sound, length }, at }) => {
    const from = Math.round(at * TICKS);
    return "drum" in sound
      ? { from, to: from + DRUM_TICKS, key: DRUM_KEYS[sound.drum], on: 9, loud: sound.strength ?? DRUM_LOUD }
      : { from, to: from + Math.max(1, Math.round(length * TICKS)), key: sound.note, on: channel, loud: sound.strength };
  });
  notes.sort((a, b) => a.from - b.from);
  const messages = notes.flatMap(({ from, to, key, on, loud }, i) => {
    // A key that's hit again was let go before that, and nothing goes on after the end
    const again = notes.find((n, k) => k > i && n.key === key && n.on === on && n.from > from)?.from ?? end;
    return [
      { at: from, off: false, bytes: [0x90 | on, key, Math.max(1, Math.min(127, Math.round(loud * 127)))] },
      { at: Math.max(from + 1, Math.min(to, again, end)), off: true, bytes: [0x80 | on, key, 0] },
    ];
  });
  messages.sort((a, b) => a.at - b.at || Number(b.off) - Number(a.off));
  let now = 0;
  const data = messages.flatMap(({ at, bytes }) => {
    const wait = at - now;
    now = at;
    return [...varied(wait), ...bytes];
  });
  return chunk("MTrk", [...named(name), ...data, ...ended(Math.max(0, end - now))]);
}

/** One track for each loop, all repeated until `beats` are full. The tempo is in a track of its own. */
export function midiFile(loops: readonly { loop: KeptLoop; name: string }[], { bpm, tidy, beats }: { bpm: number; tidy: boolean; beats: number }): Uint8Array<ArrayBuffer> {
  const tempo = [0, 0xff, 0x51, 3, ...number(Math.round(60_000_000 / bpm), 3), 0, 0xff, 0x58, 4, 4, 2, 24, 8, ...ended(0)];
  return Uint8Array.from([...chunk("MThd", [...number(1, 2), ...number(loops.length + 1, 2), ...number(TICKS, 2)]), ...chunk("MTrk", tempo), ...loops.flatMap(({ loop, name }, i) => track(loop, name, i, beats, tidy))]);
}
