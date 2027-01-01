/** Writes and plays the web demo's songs: made-up music from a genre, a tempo and a key, so the demo needs no sound files. */

export const MUSIC_RATE = 32_000;

export interface SongPlan {
  /** The same name always gives the same song. */
  name: string;
  genre: string;
  /** A whole number, so the beat stays exact. */
  bpm: number;
  /** Such as "F#m" or "Bb". */
  key: string;
  seconds: number;
}

/** 16 steps to a bar. "x" is a hit, "o" a soft one. */
interface Style {
  kick?: string;
  snare?: string;
  /** What the snare is: a drum, a clap, or a stick on the rim. */
  snareIs?: "drum" | "clap" | "rim";
  hat?: string;
  bass?: string;
  bassIs?: "round" | "synth";
  /** Every other bass note is an octave higher. */
  bassJumps?: boolean;
  chords: string;
  chordsAre: "pad" | "synth" | "keys" | "guitar" | "piano";
  /** Notes of the chord, one after the other. */
  arp?: string;
  arpIs?: "pluck" | "guitar" | "piano";
  leadIs: "voice" | "piano" | "bell";
  sevenths?: boolean;
  /** How late every other step comes, as part of a step. */
  swing?: number;
  /** The kick pushes the rest down for a moment. */
  pumps?: boolean;
}

const STYLES: Record<string, Style> = {
  Synthwave: { kick: "x...x...x...x...", snare: "....x.......x...", hat: "..x...x...x...x.", bass: "x.x.x.x.x.x.x.x.", bassIs: "synth", bassJumps: true, chords: "x...............", chordsAre: "synth", arp: "x.xx.xx.x.xx.x.x", arpIs: "pluck", leadIs: "voice", pumps: true },
  Chillout: { kick: "x.....x...x.....", snare: "....x.......x..o", snareIs: "rim", hat: "x.o.x.o.x.o.x.oo", bass: "x.....x...x.....", chords: "x.....x.........", chordsAre: "keys", arp: "....x.....x...x.", arpIs: "pluck", leadIs: "voice", sevenths: true, swing: 0.24 },
  "Indie Dance": { kick: "x...x...x...x...", snare: "....x.......x...", snareIs: "clap", hat: "o.x.o.x.o.x.o.xo", bass: "x..x..x.x..x..x.", bassIs: "synth", chords: "x..x..x...x..x..", chordsAre: "guitar", arp: "x...x..x..x...x.", arpIs: "pluck", leadIs: "voice", pumps: true },
  Ambient: { chords: "x...............", chordsAre: "pad", arp: "x.....x.....x...", arpIs: "pluck", bass: "x...............", leadIs: "bell" },
  "Indie Folk": { kick: "x.......x.......", snare: "....o.......o...", snareIs: "rim", hat: "o.o.x.o.o.o.x.o.", bass: "x.......x.....o.", chords: "x.....x...x.....", chordsAre: "guitar", arp: "x.x.x.x.x.x.x.x.", arpIs: "guitar", leadIs: "voice" },
  Electronic: { kick: "x...x...x...x...", snare: "....x.......x...", snareIs: "clap", hat: "ooxoooxoooxoooxo", bass: "x..x..x.x..x..x.", bassIs: "synth", chords: "..x...x...x...x.", chordsAre: "synth", arp: "x.x.xx.x.x.xx.x.", arpIs: "pluck", leadIs: "voice", pumps: true },
  Alternative: { kick: "x.....x.x.......", snare: "....x.......x...", hat: "x.o.x.o.x.o.x.o.", bass: "x.x.x.x.x.x.x.x.", chords: "x.x.o.x.x.o.x.o.", chordsAre: "guitar", leadIs: "voice" },
  Soul: { kick: "x..o......x.....", snare: "....x..o....x...", hat: "x.o.x.o.x.o.x.o.", bass: "x..x..x...x.x...", chords: "..x...x...x..x..", chordsAre: "keys", leadIs: "voice", sevenths: true, swing: 0.3 },
  "City Pop": { kick: "x..x..x.x..x....", snare: "....x.......x..o", hat: "x.ooxoo.x.ooxoo.", bass: "x..xx.x...x.xx..", chords: "x..x......x..x..", chordsAre: "keys", arp: "......x.x.....x.", arpIs: "pluck", leadIs: "voice", sevenths: true },
  "Bossa Nova": { kick: "x..ox..ox..ox..o", snare: "x..x..x...x..x..", snareIs: "rim", hat: "oooooooooooooooo", bass: "x.....x.x.....x.", chords: "x..x..x...x..x..", chordsAre: "guitar", leadIs: "voice", sevenths: true },
  Jazz: { snare: "......o.......o.", snareIs: "rim", hat: "x...x.x.x...x.x.", bass: "x...x...x...x...", chords: "...x......x.....", chordsAre: "piano", leadIs: "piano", sevenths: true, swing: 0.6 },
  Classical: { chords: "x...............", chordsAre: "piano", arp: "x.x.x.x.x.x.x.x.", arpIs: "piano", leadIs: "piano" },
};

const NOTES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
/** The first note of each bar's chord, as steps of the scale. */
const MINOR_CHORDS = [[0, 5, 2, 6], [0, 3, 5, 4], [0, 6, 5, 6], [5, 6, 0, 0], [0, 2, 6, 3]];
const MAJOR_CHORDS = [[0, 4, 5, 3], [0, 5, 3, 4], [3, 4, 0, 5], [0, 2, 3, 4], [5, 3, 0, 4]];

const LOOP_BARS = 8;
const PART_BARS = 4;

/** How loud drums, bass, chords, small notes and melody are in each part of a song. */
const PARTS = {
  intro: [0.6, 0.7, 1.7, 1.5, 0],
  groove: [1, 1, 1, 1, 0],
  full: [1, 1, 0.9, 0.7, 1],
  break: [0, 0.6, 1.1, 1, 1],
  outro: [0.6, 0.8, 1.5, 1.4, 0],
};
const ORDER: (keyof typeof PARTS)[] = ["groove", "full", "full", "groove", "full", "full", "break"];

const hash = (text: string) => [...text].reduce((h, c) => Math.imul(h ^ c.codePointAt(0)!, 16777619) >>> 0, 2166136261);

/** Random numbers from 0 to 1 that are the same each time. */
function randomFrom(seed: number) {
  let a = seed || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- Sounds ----

const TABLE = 2048;

/** One turn of a wave, from how loud each of its overtones is. */
function makeWave(overtones: number[]): Float32Array {
  const wave = new Float32Array(TABLE);
  overtones.forEach((loud, k) => {
    for (let i = 0; i < TABLE; i++) wave[i] += loud * Math.sin((2 * Math.PI * (k + 1) * i) / TABLE);
  });
  const peak = wave.reduce((max, v) => Math.max(max, Math.abs(v)), 1e-6);
  return wave.map((v) => v / peak);
}
const falling = (count: number, power: number) => Array.from({ length: count }, (_, k) => 1 / (k + 1) ** power);

interface Voice {
  /** It starts bright and gets softer. */
  bright: Float32Array;
  soft: Float32Array;
  softens: number;
  attack: number;
  /** How fast it fades by itself. 0 holds on like an organ. */
  fades: number;
  release: number;
  /** How far apart left and right are tuned. Wide sounds stay when karaoke takes away the middle. */
  wide: number;
  vibrato?: number;
}

const soft = makeWave(falling(4, 2));
const VOICES = {
  pad: { bright: makeWave(falling(8, 1.5)), soft, softens: 0.5, attack: 0.5, fades: 0, release: 0.9, wide: 0.004 },
  synth: { bright: makeWave(falling(18, 1)), soft: makeWave(falling(9, 1.4)), softens: 2, attack: 0.02, fades: 0.35, release: 0.18, wide: 0.0045 },
  keys: { bright: makeWave([1, 0.35, 0.08, 0.2, 0, 0.06]), soft: makeWave([1, 0.18, 0.03]), softens: 6, attack: 0.004, fades: 1.5, release: 0.16, wide: 0.0018 },
  guitar: { bright: makeWave(falling(16, 0.9)), soft: makeWave(falling(6, 1.6)), softens: 9, attack: 0.003, fades: 2.8, release: 0.1, wide: 0.0016 },
  piano: { bright: makeWave([1, 0.6, 0.32, 0.26, 0.12, 0.1, 0.06]), soft: makeWave([1, 0.32, 0.1]), softens: 5, attack: 0.003, fades: 1.7, release: 0.25, wide: 0.0011 },
  pluck: { bright: makeWave(falling(14, 0.9)), soft, softens: 16, attack: 0.002, fades: 6, release: 0.08, wide: 0.003 },
  bell: { bright: makeWave([1, 0, 0.4, 0, 0, 0.18]), soft: makeWave([1, 0, 0.1]), softens: 3, attack: 0.01, fades: 1.1, release: 0.8, wide: 0.0015 },
  round: { bright: makeWave([1, 0.5, 0.2, 0.08]), soft: makeWave([1, 0.25]), softens: 8, attack: 0.005, fades: 1.2, release: 0.06, wide: 0 },
  bass: { bright: makeWave(falling(12, 1)), soft: makeWave(falling(5, 1.4)), softens: 10, attack: 0.004, fades: 1.5, release: 0.04, wide: 0 },
} satisfies Record<string, Voice>;

/** Someone singing "ah": the overtones near these pitches are loud, whatever the note is. */
function singing(hertz: number): Voice {
  const near = (f: number, at: number, width: number) => Math.exp(-(((f - at) / width) ** 2));
  const ah = Array.from({ length: Math.min(18, Math.floor(6000 / hertz)) }, (_, k) => {
    const f = hertz * (k + 1);
    return 0.16 / (k + 1) + near(f, 720, 260) + 0.55 * near(f, 1180, 260) + 0.2 * near(f, 2700, 500);
  });
  return { bright: makeWave(ah), soft: makeWave(ah), softens: 0, attack: 0.05, fades: 0.25, release: 0.12, wide: 0, vibrato: 0.006 };
}

/** One instrument for the whole loop. What rings past the end goes on at the start, so the loop has no seam. */
class Track {
  readonly left: Float32Array;
  readonly right: Float32Array;
  constructor(readonly length: number) {
    this.left = new Float32Array(length);
    this.right = new Float32Array(length);
  }

  /** `pan` is from -1 (left) to 1. */
  tone(voice: Voice, at: number, seconds: number, hertz: number, loud: number, pan = 0) {
    const { bright, soft, softens, attack, fades, release, wide, vibrato = 0 } = voice;
    const held = Math.round(seconds * MUSIC_RATE);
    const count = Math.min(this.length, held + Math.round(release * 3 * MUSIC_RATE));
    const step = (hertz * TABLE) / MUSIC_RATE;
    const rise = attack * MUSIC_RATE;
    const [fade, darken, let_go] = [fades, softens, 1 / release].map((speed) => Math.exp(-speed / MUSIC_RATE));
    const [toLeft, toRight] = [loud * Math.min(1, 1 - pan), loud * Math.min(1, 1 + pan)];
    let [a, b, level, light] = [0, wide ? TABLE * 0.3 : 0, 1, 1];
    for (let i = 0, to = Math.round(at) % this.length; i < count; i++) {
      const bend = vibrato && i > 6000 ? 1 + vibrato * Math.sin((i * 2 * Math.PI * 5.4) / MUSIC_RATE) : 1;
      a += step * (1 - wide) * bend;
      b += step * (1 + wide) * bend;
      const gain = level * (i < rise ? i / rise : 1);
      const [ia, ib] = [a & (TABLE - 1), b & (TABLE - 1)];
      this.left[to] += (soft[ia] + (bright[ia] - soft[ia]) * light) * gain * toLeft;
      this.right[to] += (soft[ib] + (bright[ib] - soft[ib]) * light) * gain * toRight;
      level *= i < held ? fade : let_go;
      light *= darken;
      if (++to === this.length) to = 0;
    }
  }

  /** Drums and other short sounds. `sound` gets the time in seconds. */
  hit(at: number, seconds: number, loud: number, pan: number, sound: (t: number) => number) {
    const count = Math.round(seconds * MUSIC_RATE);
    for (let i = 0, to = Math.round(at) % this.length; i < count; i++) {
      const v = sound(i / MUSIC_RATE) * loud;
      this.left[to] += v * Math.min(1, 1 - pan);
      this.right[to] += v * Math.min(1, 1 + pan);
      if (++to === this.length) to = 0;
    }
  }

  /** An echo that goes from side to side, and a small room. */
  addSpace(echoSamples: number, echo: number, room: number) {
    const { length, left, right } = this;
    const mixed = Float32Array.from(left, (v, i) => (v + right[i]) / 2);
    const wet = (from: Float32Array, to: Float32Array, delay: number, back: number, loud: number) => {
      const line = new Float32Array(length);
      // Twice, so the end of the loop is heard at its start
      for (let i = 0; i < length * 2; i++) {
        const at = i % length;
        line[at] = from[at] + back * line[(at - delay + length) % length];
      }
      for (let i = 0; i < length; i++) to[i] += line[(i - delay + length) % length] * loud;
    };
    wet(mixed, left, Math.round(echoSamples), 0.35, echo);
    wet(mixed, right, Math.round(echoSamples * 1.5), 0.3, echo * 0.8);
    for (const [to, delays] of [[left, [1231, 1567, 1933]], [right, [1297, 1609, 2039]]] as const) {
      for (const delay of delays) wet(mixed, to, delay, 0.78, room / 3);
    }
  }
}

const turns = (t: number) => Math.sin(2 * Math.PI * t);

function drumKit(random: () => number) {
  let last = 0;
  const hiss = () => {
    const white = random() * 2 - 1;
    const high = white - last;
    last = white;
    return high;
  };
  return {
    kick: (t: number) => turns(47 * t + 3.4 * (1 - Math.exp(-t * 34))) * Math.exp(-t * 8.5) * Math.min(1, t * 900),
    drum: (t: number) => ((random() * 2 - 1) * 0.55 + turns(188 * t) * 0.5 * Math.exp(-t * 12)) * Math.exp(-t * 17),
    clap: (t: number) => hiss() * 0.6 * (Math.exp(-t * 20) * 0.7 + (t < 0.03 ? Math.exp(-(t % 0.01) * 300) : 0)),
    rim: (t: number) => (turns(820 * t) * 0.5 + turns(1710 * t) * 0.3 + hiss() * 0.2) * Math.exp(-t * 70),
    hat: (t: number) => hiss() * Math.exp(-t * 62) * 0.5,
    openHat: (t: number) => hiss() * Math.exp(-t * 17) * 0.45,
  };
}

// ---- Writing the song ----

function readKey(key: string): { tonic: number; minor: boolean } {
  const [, letter, sign, minor] = /^([A-G])([#b]?)(m?)/.exec(key) ?? ["", "A", "", "m"];
  return { tonic: NOTES[letter] + (sign === "#" ? 1 : sign === "b" ? -1 : 0), minor: minor === "m" };
}
const hertzOf = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** The five instruments, each as long as the loop. */
function playLoop({ name, genre, bpm, key }: SongPlan): Track[] {
  const style = STYLES[genre] ?? STYLES.Chillout;
  const random = randomFrom(hash(name));
  const { tonic, minor } = readKey(key);
  const scale = minor ? MINOR : MAJOR;
  const progressions = minor ? MINOR_CHORDS : MAJOR_CHORDS;
  const progression = progressions[Math.floor(random() * progressions.length)];
  const inScale = (step: number) => tonic + scale[((step % 7) + 7) % 7] + 12 * Math.floor(step / 7);
  /** The same note in the octave that starts at `from`. */
  const near = (midi: number, from: number) => from + ((((midi - from) % 12) + 12) % 12);

  const beat = (60 / bpm) * MUSIC_RATE;
  const stepSamples = beat / 4;
  const length = Math.round(beat * 4 * LOOP_BARS);
  const [drums, bass, chords, small, lead] = Array.from({ length: 5 }, () => new Track(length));
  const kit = drumKit(random);
  const at = (bar: number, step: number) => (bar * 16 + step + (step % 2 ? style.swing ?? 0 : 0)) * stepSamples;
  const eachHit = (pattern: string | undefined, play: (step: number, loud: number, steps: number) => void) => {
    if (!pattern) return;
    for (let step = 0; step < 16; step++) {
      if (pattern[step] === ".") continue;
      let steps = 1;
      while (step + steps < 16 && pattern[step + steps] === ".") steps++;
      play(step, pattern[step] === "x" ? 1 : 0.45, steps);
    }
  };
  const stepSeconds = stepSamples / MUSIC_RATE;

  /** Up or down a little from the note before, over two bars. */
  const motif = Array.from({ length: 16 }, (_, i) => ({
    sings: random() < (i % 4 === 0 ? 0.85 : i % 2 === 0 ? 0.6 : 0.3),
    move: Math.floor(random() * 5) - 2,
  }));
  let sung = 2;

  for (let bar = 0; bar < LOOP_BARS; bar++) {
    const root = progression[bar % 4];
    const tones = [0, 2, 4, ...(style.sevenths ? [6] : [])].map((up) => inScale(root + up));
    const lastBar = bar % 4 === 3;

    eachHit(style.kick, (step, loud) => drums.hit(at(bar, step), 0.45, loud * 0.85, 0, kit.kick));
    eachHit(style.snare, (step, loud) => drums.hit(at(bar, step), 0.3, loud * (style.snareIs === "rim" ? 0.3 : 0.5), style.snareIs === "rim" ? 0.25 : 0, kit[style.snareIs ?? "drum"]));
    eachHit(style.hat, (step, loud) => {
      const open = lastBar && step >= 14;
      drums.hit(at(bar, step), open ? 0.22 : 0.09, loud * (0.2 + random() * 0.05), step % 4 ? 0.35 : -0.2, open ? kit.openHat : kit.hat);
    });
    // A few extra hits before the next part
    if (lastBar && style.snare && style.snareIs !== "rim") {
      for (const step of [13, 14, 15]) if (random() < 0.6) drums.hit(at(bar, step), 0.2, 0.22, 0, kit.drum);
    }

    let notes = 0;
    eachHit(style.bass, (step, loud, steps) => {
      const up = style.bassJumps && notes++ % 2 ? 12 : !style.bassJumps && step >= 12 && random() < 0.5 ? 7 : 0;
      const walking = genre === "Jazz" ? tones[(step / 4) % tones.length] : inScale(root) + up;
      const midi = genre === "Jazz" ? near(walking, 36) : near(inScale(root), 33) + up;
      bass.tone(VOICES[style.bassIs === "synth" ? "bass" : "round"], at(bar, step), steps * stepSeconds * 0.85, hertzOf(midi), loud * 0.5);
    });

    const chordNotes = tones.map((t) => near(t, 55)).sort((a, b) => a - b);
    const chordVoice = VOICES[style.chordsAre];
    eachHit(style.chords, (step, loud, steps) => {
      const strum = style.chordsAre === "guitar" ? 0.011 * MUSIC_RATE : 0;
      const long = steps * stepSeconds * (style.chordsAre === "guitar" || style.chordsAre === "keys" ? 0.9 : 0.98);
      chordNotes.forEach((midi, i) => chords.tone(chordVoice, at(bar, step) + i * strum, long, hertzOf(midi), loud * 0.15, (i / (chordNotes.length - 1)) * 0.9 - 0.45));
      if (style.chordsAre === "pad" || style.chordsAre === "piano") chords.tone(chordVoice, at(bar, step), long, hertzOf(near(tones[0], 43)), loud * 0.14);
    });

    const ladder = [...chordNotes, chordNotes[0] + 12, chordNotes[1] + 12];
    let rung = bar % 2 ? 2 : 0;
    eachHit(style.arp, (step, loud, steps) => {
      const midi = ladder[rung++ % ladder.length] + (style.arpIs === "guitar" || style.arpIs === "piano" ? 0 : 12);
      small.tone(VOICES[style.arpIs ?? "pluck"], at(bar, step), steps * stepSeconds, hertzOf(midi), loud * 0.15, rung % 2 ? 0.55 : -0.55);
    });

    // The melody says the same thing twice, then ends on a long note
    const line = motif.slice((bar % 2) * 8, (bar % 2) * 8 + 8);
    const ends = lastBar;
    for (let i = 0; i < 8; i++) {
      if (!line[i].sings || (ends && i > 2)) continue;
      let eighths = 1;
      while (i + eighths < 8 && !line[i + eighths].sings) eighths++;
      if (ends && i > 0) eighths = 4;
      sung = Math.max(-2, Math.min(7, sung + line[i].move * (bar >= 6 ? -1 : 1)));
      let midi = near(tonic, 60) + inScale(sung) - tonic;
      // Strong beats fit the chord
      if (i % 4 === 0) {
        const fits = tones.flatMap((t) => [near(t, 57), near(t, 69)]);
        midi = fits.reduce((best, t) => (Math.abs(t - midi) < Math.abs(best - midi) ? t : best));
      }
      const hertz = hertzOf(midi);
      const voice = style.leadIs === "voice" ? singing(hertz) : VOICES[style.leadIs];
      lead.tone(voice, at(bar, i * 2), Math.min(eighths, 6) * 2 * stepSeconds * 0.9, hertz, style.leadIs === "voice" ? 0.3 : 0.24);
    }
  }

  const airy = genre === "Ambient" || genre === "Classical";
  chords.addSpace(beat * 0.75, airy ? 0.25 : 0.1, airy ? 0.5 : 0.22);
  small.addSpace(beat * 0.75, 0.38, airy ? 0.5 : 0.2);
  lead.addSpace(beat * 0.75, 0.2, airy ? 0.45 : 0.24);
  if (style.pumps) {
    for (const { left, right } of [bass, chords, small]) {
      for (let i = 0; i < length; i++) {
        const low = 1 - 0.55 * Math.exp((-(i % beat) / MUSIC_RATE) * 9);
        left[i] *= low;
        right[i] *= low;
      }
    }
  }
  return [drums, bass, chords, small, lead];
}

/** Which part plays in each stretch of four bars. */
export function partsOf(count: number): (keyof typeof PARTS)[] {
  return Array.from({ length: count }, (_, i) => (i === 0 ? "intro" : i === count - 1 ? "outro" : ORDER[(i - 1) % ORDER.length]));
}

const LOUD = 0.17;
const FADE_SECONDS = 5;
/** Parts change this fast, without a click. */
const CHANGE_SAMPLES = 600;

/** The whole song as a WAV file: 16 bits, left and right. */
export function composeSong(plan: SongPlan): ArrayBuffer {
  const loop = playLoop(plan);
  const { length } = loop[0];
  const total = Math.round(plan.seconds * MUSIC_RATE);
  const partSamples = (length / LOOP_BARS) * PART_BARS;
  const parts = partsOf(Math.max(2, Math.ceil(total / partSamples)));

  // As loud as every other song when everyone plays
  let power = 0;
  for (let i = 0; i < length; i += 7) power += loop.reduce((sum, { left }) => sum + left[i], 0) ** 2;
  const gain = LOUD / Math.sqrt(power / (length / 7) || 1);

  const wav = makeWav(total);
  const out = new Int16Array(wav, 44);
  // Without drums, a song starts as loud as it goes on
  const most = STYLES[plan.genre] && !STYLES[plan.genre].kick ? 1.1 : 2;
  const levels = (part: keyof typeof PARTS) => PARTS[part].map((v) => Math.min(most, v) * gain);
  const now = levels(parts[0]);
  const [[drumsL, drumsR], [bassL, bassR], [chordsL, chordsR], [smallL, smallR], [leadL, leadR]] = loop.map((t) => [t.left, t.right]);
  const fadeFrom = total - Math.min(total / 2, FADE_SECONDS * MUSIC_RATE);
  for (let i = 0, from = 0; i < total; ) {
    const part = Math.min(parts.length - 1, Math.floor(i / partSamples));
    const aim = levels(parts[part]);
    const end = Math.min(total, part === parts.length - 1 ? total : Math.ceil((part + 1) * partSamples));
    const step = aim.map((v, k) => (v - now[k]) / CHANGE_SAMPLES);
    let [d, b, c, s, l] = now;
    for (const begin = i; i < end; i++) {
      if (i - begin < CHANGE_SAMPLES) {
        d += step[0]; b += step[1]; c += step[2]; s += step[3]; l += step[4];
      }
      const fade = i > fadeFrom ? (total - i) / (total - fadeFrom) : 1;
      out[i * 2] = limit((drumsL[from] * d + bassL[from] * b + chordsL[from] * c + smallL[from] * s + leadL[from] * l) * fade);
      out[i * 2 + 1] = limit((drumsR[from] * d + bassR[from] * b + chordsR[from] * c + smallR[from] * s + leadR[from] * l) * fade);
      if (++from === length) from = 0;
    }
    aim.forEach((v, k) => (now[k] = v));
  }
  return wav;
}

/** Rounds off the loudest peaks instead of cutting them. */
function limit(v: number): number {
  const x = v < -1.5 ? -1.5 : v > 1.5 ? 1.5 : v;
  return (x - (x * x * x) / 6.75) * 31_000;
}

function makeWav(samples: number): ArrayBuffer {
  const bytes = samples * 4;
  const wav = new ArrayBuffer(44 + bytes);
  const view = new DataView(wav);
  const write = (at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  write(0, "RIFF");
  view.setUint32(4, 36 + bytes, true);
  write(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, MUSIC_RATE, true);
  view.setUint32(28, MUSIC_RATE * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, bytes, true);
  return wav;
}
