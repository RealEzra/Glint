/**
 * A grand piano, worked out from how one makes its sound: a felt hammer hits two or three strings at an eighth of their
 * length, stiff strings have overtones that are a little too high, high ones fade first, and a note fades quickly and
 * then slowly because its strings drift apart. That needs no recordings, and each note is only made once.
 */

/** Every third note is made, and the ones beside it are played a little faster or slower. */
const APART = 3;
const LOWEST = 21;
const HIGHEST = 108;
const MOST_TONES = 48;
/** Quieter than this is nothing. */
const FAINT = 0.0008;
/** As loud as this on average at the start, whatever the note. */
const LOUD = 0.25;
const LOUD_SECONDS = 0.4;
/** Peaks don't get louder than this. */
const TOP = 1.3;
const STEP = 64;

/** The note that was made for this one. */
export const madeNote = (note: number) => Math.max(LOWEST, Math.min(HIGHEST, LOWEST + Math.round((note - LOWEST) / APART) * APART));

/** The same numbers each time, so a note always sounds the same. */
function dice(seed: number) {
  let state = seed * 7919 + 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** How long a note rings until it has faded by about two thirds, in seconds. Low strings ring longest. */
const ringOf = (note: number) => Math.min(6, 3.6 * 2 ** ((36 - note) / 16.5));
export const pianoSeconds = (note: number) => Math.min(9, Math.max(1.2, ringOf(note) * 6));

type Sides = [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];

/** One note as it sounds when it's hit hard, for the left and the right ear. */
export function makePianoNote(note: number, rate: number): Sides {
  const work = making(note, rate);
  for (;;) {
    const { done, value } = work.next();
    if (done) return value;
  }
}

/** The same in small steps, so other work can go on between them. */
function* making(note: number, rate: number): Generator<undefined, Sides> {
  const length = Math.round(pianoSeconds(note) * rate);
  const [left, right] = [new Float32Array(length), new Float32Array(length)];
  const random = dice(note);
  const base = 440 * 2 ** ((note - 69) / 12);
  const stiff = 1.3e-4 * 10 ** ((note - 36) * 0.021);
  const ring = ringOf(note);
  // The felt is soft, so it swallows the highest tones. Small hammers are harder
  const felt = 1500 + base * 2.2;
  // Low notes come from the left, as for whoever plays
  const side = (note - 64) / 88;

  for (let n = 1; n <= MOST_TONES; n++) {
    const hertz = n * base * Math.sqrt((1 + stiff * n * n) / (1 + stiff));
    if (hertz > Math.min(rate * 0.45, 14_000)) break;
    // Where the hammer hits, some tones can't swing
    const hit = 0.12 + 0.88 * Math.abs(Math.sin((Math.PI * n) / 8.3));
    // The soundboard is too small for the lowest tones
    const board = (hertz * hertz) / (hertz * hertz + 75 * 75);
    const loud = (hit * board * Math.exp(-hertz / felt) * (0.8 + 0.4 * random())) / n ** 0.45;
    if (loud < FAINT) continue;
    const fades = 1 / ring + (hertz / 1000) * 0.5 + (hertz / 1000) ** 2 * 0.012;
    // Together at first, and what's left rings on by itself
    for (const [part, speed, drift] of [[0.78, 1.35, 0], [0.3, 0.45, 0.08 + random() * 0.17]]) {
      const turn = (2 * Math.PI * (hertz + drift * (0.6 + hertz / 2500))) / rate;
      const pan = Math.max(-0.45, Math.min(0.45, side * 0.5 + (random() - 0.5) * 0.5));
      // A swinging tone is the one before it, turned a little further
      const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
      let [x, y] = [1, 0];
      const shrink = Math.exp((-fades * speed * STEP) / rate);
      let level = loud * part;
      for (let i = 0; i < length && level > FAINT * 0.25; i += STEP) {
        const end = Math.min(length, i + STEP);
        const next = level * shrink;
        const change = (next - level) / STEP;
        for (let k = i; k < end; k++) {
          const v = y * level;
          left[k] += v * (1 - pan);
          right[k] += v * (1 + pan);
          level += change;
          [x, y] = [x * cos - y * sin, x * sin + y * cos];
        }
        level = next;
      }
      yield;
    }
  }
  let peak = 0;
  for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  const scale = Math.min(LOUD / (levelOf(left, right, rate) || 1), TOP / (peak || 1));

  // The hammer itself: a dull knock on the wood, and a little felt
  const knocks = [[92, 0.05, 30], [175, 0.045, 38], [310, 0.03, 55], [690, 0.012, 90]].map(([hertz, loud, fades]) => ({ turn: (2 * Math.PI * hertz) / rate, loud, fades: fades / rate }));
  const felts = 0.05 + Math.max(0, note - 60) * 0.0012;
  let soft = 0;
  const rise = Math.round(rate * (0.0022 - 0.0012 * ((note - LOWEST) / (HIGHEST - LOWEST))));
  const ending = Math.round(rate * 0.25);
  for (let i = 0; i < length; i++) {
    let knock = 0;
    if (i < rate * 0.25) {
      for (const { turn, loud, fades } of knocks) knock += Math.sin(turn * i) * loud * Math.exp(-fades * i);
      soft += (random() * 2 - 1 - soft) * 0.3;
      knock += soft * felts * Math.exp((-i / rate) * 130);
    }
    // A hammer stays on the string for a moment, and the end has to be silent
    const shape = (i < rise ? Math.sin(((i / rise) * Math.PI) / 2) ** 2 : 1) * Math.min(1, (length - 1 - i) / ending);
    left[i] = (left[i] * scale + knock) * shape;
    right[i] = (right[i] * scale + knock) * shape;
  }
  return [left, right];
}

/** How loud the start of a note is on average. */
export function levelOf(left: Float32Array, right: Float32Array, rate: number): number {
  const count = Math.min(left.length, Math.round(LOUD_SECONDS * rate));
  let sum = 0;
  for (let i = 0; i < count; i++) sum += (left[i] ** 2 + right[i] ** 2) / 2;
  return Math.sqrt(sum / count);
}

/** What was made for each instrument. It goes when the instrument does, since it's a few dozen megabytes. */
const made = new WeakMap<BaseAudioContext, Map<number, AudioBuffer>>();

/** Lets another context use the notes that were made for this one. They only work out a little faster or slower there. */
export function lendPiano(from: BaseAudioContext, to: BaseAudioContext) {
  const notes = made.get(from);
  if (notes) made.set(to, new Map(notes));
}

/** Low notes have nothing that high, so they need half as many samples. */
const rateFor = (context: BaseAudioContext, from: number) => (from < 60 ? context.sampleRate / 2 : context.sampleRate);

function keep(context: BaseAudioContext, from: number, sides: Sides): AudioBuffer {
  const buffer = new AudioBuffer({ length: sides[0].length, numberOfChannels: 2, sampleRate: rateFor(context, from) });
  sides.forEach((samples, i) => buffer.copyToChannel(samples, i));
  const notes = made.get(context) ?? new Map<number, AudioBuffer>();
  made.set(context, notes.set(from, buffer));
  return buffer;
}

/** The note that's closest, made now if it isn't there yet. That takes a few hundredths of a second. */
export function pianoNote(context: BaseAudioContext, note: number): { buffer: AudioBuffer; from: number } {
  const from = madeNote(note);
  return { buffer: made.get(context)?.get(from) ?? keep(context, from, makePianoNote(from, rateFor(context, from))), from };
}

/** Of each moment, this much is for making notes, and then the page gets a turn. */
const WORK_MS = 6;
const REST_MS = 12;

/** Makes the notes ahead of time, from the middle outwards. Returns a way to stop. */
export function tunePiano(context: BaseAudioContext): () => void {
  const notes = Array.from({ length: (HIGHEST - LOWEST) / APART + 1 }, (_, i) => LOWEST + i * APART).sort((a, b) => Math.abs(a - 62) - Math.abs(b - 62));
  let timer = 0;
  let work: { from: number; steps: Generator<undefined, Sides> } | null = null;
  const go = () => {
    const until = performance.now() + WORK_MS;
    while (performance.now() < until) {
      if (!work) {
        const from = notes.shift();
        if (from === undefined) return;
        if (made.get(context)?.has(from)) continue;
        work = { from, steps: making(from, rateFor(context, from)) };
      }
      const { done, value } = work.steps.next();
      if (!done) continue;
      keep(context, work.from, value);
      work = null;
    }
    timer = window.setTimeout(go, REST_MS);
  };
  timer = window.setTimeout(go, REST_MS);
  return () => window.clearTimeout(timer);
}

/** A soft touch sounds darker, not only quieter. In hertz. */
export const brightness = (note: number, strength: number) => Math.min(18_000, 440 * 2 ** ((note - 69) / 12) * 2 + 500 * 2 ** (strength * 5.5));
