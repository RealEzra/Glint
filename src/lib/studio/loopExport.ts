/** Makes files out of loops. They're worked out instead of recorded, so they're exact, and repeat without a gap. */
import { lendPiano, pianoNote } from "@/lib/studio/grandPiano";
import { Instrument } from "@/lib/studio/instrument";
import type { KeptLoop, LoopSet } from "@/lib/studio/loopBook";
import { BEATS_PER_BAR, eventsBetween } from "@/lib/studio/loopStation";
import { midiFile } from "@/lib/studio/midiFile";
import { peakOf, toWav } from "@/lib/studio/wav";

const RATE = 48_000;
const MOST_BARS = 64;
/** Echoes and rooms are silent after this, so what rings into the start of the file is complete. */
const RINGS_SECONDS = 12;
/** What keeps many notes from getting too loud looks this far ahead. */
const LOOKS_AHEAD = 0.006;
/** A little below the loudest possible. */
const PEAK = 0.89;

const PIECE_SECONDS = 1;

const common = (a: number, b: number): number => (b === 0 ? a : common(b, a % b));

/** After how many beats all of them are at their start again. Loops of 3, 5 and 7 bars would take too long, so that's `cut`. */
export function beatsOf(loops: readonly Pick<KeptLoop, "beats">[]): { beats: number; cut: boolean } {
  const bars = loops.reduce((all, { beats }) => (all * (beats / BEATS_PER_BAR)) / common(all, beats / BEATS_PER_BAR), 1);
  return { beats: Math.min(MOST_BARS, bars) * BEATS_PER_BAR, cut: bars > MOST_BARS };
}

type Sides = [Float32Array, Float32Array];

/** `plain` leaves out what evens the loudness, for loops that someone puts together again. */
async function render(loops: readonly KeptLoop[], beats: number, set: LoopSet, lender: BaseAudioContext | undefined, plain: boolean): Promise<Sides> {
  const beat = 60 / set.bpm;
  const length = Math.round(beats * beat * RATE);
  const held = Math.max(0, ...loops.flatMap((l) => l.events.map((e) => e.length)));
  // It begins earlier, and that part is left out
  const before = Math.ceil(RINGS_SECONDS / beat + held);
  const skip = Math.round(before * beat * RATE);
  const late = plain ? 0 : Math.round(LOOKS_AHEAD * RATE);
  const context = new OfflineAudioContext(2, skip + length + late, RATE);
  if (lender) lendPiano(lender, context);
  const instrument = new Instrument({ context, plain });
  instrument.setBeat(beat);
  if (set.own) instrument.setOwn(set.own);
  const all = loops
    .flatMap((loop) => eventsBetween({ ...loop, state: "playing", start: 0 }, -before, beats + (late + 1) / RATE / beat, set.tidy))
    .sort((a, b) => a.at - b.at);
  // Each piano note can take a moment to make, and the page goes on between them
  for (const note of new Set(all.flatMap(({ event: { sound } }) => ("voice" in sound && sound.voice === "piano" ? [sound.note] : [])))) {
    pianoNote(context, note);
    await new Promise((done) => setTimeout(done));
  }
  let next = 0;
  /** Starts what comes before a moment of the file, in seconds. */
  const start = (until: number) => {
    for (; next < all.length; next++) {
      const { event: { sound, length: lasts }, at } = all[next];
      const time = skip / RATE + at * beat;
      if (time >= until) return;
      const wait = time - context.currentTime;
      if ("drum" in sound) instrument.hit(sound.drum, wait, sound.strength);
      else instrument.pluck(sound.note, sound.voice, { cents: sound.cents, strength: sound.strength, wait, length: lasts * beat });
    }
  };
  // Thousands of notes that all wait for their turn would make each moment slow, so they come a little before it
  const end = context.length / RATE;
  if ("suspend" in context) {
    for (let at = PIECE_SECONDS; at < end; at += PIECE_SECONDS) {
      void context.suspend(at).then(() => {
        start(at + PIECE_SECONDS + 0.1);
        return context.resume();
      });
    }
    start(PIECE_SECONDS + 0.1);
  } else start(Infinity);
  const sound = await context.startRendering();
  return [0, 1].map((side) => sound.getChannelData(side).slice(skip + late, skip + late + length)) as Sides;
}

export interface ExportedFile {
  /** What goes behind the name, such as " loop 2". */
  which: string;
  ending: "wav" | "mid";
  data: Blob;
}

/** `split` makes a file for each loop, also for muted ones. `lender` has piano notes that are made already. */
export async function exportLoops(set: LoopSet, kind: "wav" | "mid", split: boolean, lender?: BaseAudioContext): Promise<{ files: ExportedFile[]; cut: boolean }> {
  const all = set.loops.flatMap((loop, i) => (loop && (split || !loop.muted) ? [{ loop, name: `Loop ${i + 1}` }] : []));
  if (all.length === 0) throw new Error("All loops are muted, so there's nothing to hear.");
  const { beats, cut } = beatsOf(all.map((l) => l.loop));
  const groups = split ? all.map((l) => ({ which: ` ${l.name.toLowerCase()}`, loops: [l], beats: l.loop.beats })) : [{ which: "", loops: all, beats }];
  if (kind === "mid") {
    return { cut: cut && !split, files: groups.map((g) => ({ which: g.which, ending: kind, data: new Blob([midiFile(g.loops, { bpm: set.bpm, tidy: set.tidy, beats: g.beats })], { type: "audio/midi" }) })) };
  }
  const sounds: Sides[] = [];
  for (const g of groups) sounds.push(await render(g.loops.map((l) => l.loop), g.beats, set, lender, split));
  // The same for all of them, so they're as loud to each other as they were
  const peak = Math.max(...sounds.map(peakOf));
  return { cut: cut && !split, files: groups.map((g, i) => ({ which: g.which, ending: kind, data: new Blob([toWav(sounds[i], RATE, peak > 0 ? PEAK / peak : 1)], { type: "audio/wav" }) })) };
}
