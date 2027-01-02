/** Measures how late a MIDI controller's messages come, so people can tell where a delay is from. */

const WINDOW_MS = 5000;
const SHOWN = 8;
/** The same key again this soon is the same press, heard through two ports. */
const TWICE_MS = 30;

const KINDS: [from: number, name: string][] = [
  [0xfe, "sensing"],
  [0xf8, "clock"],
  [0xf0, "other"],
  [0xe0, "pitch wheel"],
  [0xd0, "pressure"],
  [0xc0, "program"],
  [0xb0, "knobs"],
  [0xa0, "pressure"],
  [0x80, "keys"],
];
export const midiKind = (status: number) => KINDS.find(([from]) => status >= from)?.[1] ?? "other";

interface Heard {
  at: number;
  kind: string;
  /** How long it took from the computer to Glint, in milliseconds. */
  waited: number;
}

export class MidiMeter {
  private heard: Heard[] = [];
  private pressed: { note: number; at: number }[] = [];
  /** Keys that came twice. */
  twice = 0;
  notes: { note: number; waited: number }[] = [];

  /** `now` and `waited` are in milliseconds. */
  hear(data: ArrayLike<number>, waited: number, now: number) {
    const status = data[0];
    this.heard = this.heard.filter((h) => now - h.at < WINDOW_MS);
    this.heard.push({ at: now, kind: midiKind(status), waited });
    if ((status & 0xf0) !== 0x90 || !data[2]) return;
    const note = (status & 0x0f) * 128 + data[1];
    this.pressed = this.pressed.filter((p) => now - p.at < TWICE_MS);
    if (this.pressed.some((p) => p.note === note)) this.twice++;
    this.pressed.push({ note, at: now });
    this.notes = [{ note: data[1], waited }, ...this.notes].slice(0, 200);
  }

  /** The keys that were pressed last. */
  get last() {
    return this.notes.slice(0, SHOWN);
  }

  /** The usual and the longest wait of all keys, or null before the first one. */
  get waits(): { usual: number; longest: number } | null {
    const all = this.notes.map((n) => n.waited).sort((a, b) => a - b);
    return all.length > 0 ? { usual: all[Math.floor(all.length / 2)], longest: all[all.length - 1] } : null;
  }

  /** Messages in each second, by what they are. */
  rates(now: number): Record<string, number> {
    const count: Record<string, number> = {};
    for (const h of this.heard) if (now - h.at < WINDOW_MS) count[h.kind] = (count[h.kind] ?? 0) + 1;
    return Object.fromEntries(Object.entries(count).map(([kind, n]) => [kind, Math.round((n * 10_000) / WINDOW_MS) / 10]));
  }
}
