/** Small noises for the surprises, made from hiss. Each starts at `at`, in the context's own time, and ends by itself. */

const SILENT = 0.0001;
const hisses = new WeakMap<BaseAudioContext, AudioBuffer>();

/** Two seconds of hiss, which are enough for everything here. */
function hiss(context: BaseAudioContext): AudioBuffer {
  const made = hisses.get(context);
  if (made) return made;
  const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  hisses.set(context, buffer);
  return buffer;
}

interface Band {
  type?: BiquadFilterType;
  frequency: number;
  Q?: number;
}

/** Hiss through some filters, as loud as `shape` says: pairs of seconds and loudness. */
function breath(context: BaseAudioContext, to: AudioNode, at: number, bands: readonly Band[], shape: readonly (readonly [seconds: number, loud: number])[]) {
  const source = new AudioBufferSourceNode(context, { buffer: hiss(context), loop: true });
  const level = new GainNode(context, { gain: SILENT });
  let last: AudioNode = source;
  for (const { type = "bandpass", frequency, Q = 1 } of bands) last = last.connect(new BiquadFilterNode(context, { type, frequency, Q }));
  last.connect(level).connect(to);
  level.gain.setValueAtTime(SILENT, at);
  for (const [seconds, loud] of shape) level.gain.linearRampToValueAtTime(Math.max(SILENT, loud), at + seconds);
  source.start(at, Math.random());
  source.stop(at + shape[shape.length - 1][0]);
  source.onended = () => level.disconnect();
}

/** A cat purrs about 26 times a second, a little faster while it breathes in. */
export function purr(context: BaseAudioContext, to: AudioNode, at = context.currentTime) {
  const breaths = [[0, 0.95, 27, 0.8], [1.02, 1.15, 24, 1]] as const;
  for (const [late, long, speed, loud] of breaths) {
    const from = at + late;
    const flutter = new GainNode(context, { gain: 0.5 });
    const wave = new OscillatorNode(context, { type: "triangle", frequency: speed });
    wave.connect(new GainNode(context, { gain: 0.5 })).connect(flutter.gain);
    flutter.connect(to);
    breath(context, flutter, from, [{ type: "lowpass", frequency: 420, Q: 0.5 }, { type: "highpass", frequency: 60, Q: 0.5 }], [[long * 0.3, loud], [long * 0.7, loud * 0.9], [long, 0]]);
    wave.start(from);
    wave.stop(from + long);
    wave.onended = () => flutter.disconnect();
  }
}

/* ---- In the concert hall ---- */

const halls = new WeakMap<BaseAudioContext, AudioBuffer>();

/** Somewhere far back in a big hall: dull, and with more echo than sound. */
function farBack(context: BaseAudioContext, to: AudioNode, side: number, lastsSeconds: number): AudioNode {
  let echo = halls.get(context);
  if (!echo) {
    echo = context.createBuffer(2, Math.round(context.sampleRate * 1.8), context.sampleRate);
    for (const channel of [0, 1]) {
      const samples = echo.getChannelData(channel);
      for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() * 2 - 1) * Math.exp((-6 * i) / samples.length);
    }
    halls.set(context, echo);
  }
  const into = new BiquadFilterNode(context, { type: "lowpass", frequency: 3200, Q: 0.3 });
  const place = new StereoPannerNode(context, { pan: side });
  into.connect(new GainNode(context, { gain: 0.35 })).connect(place);
  into.connect(new ConvolverNode(context, { buffer: echo })).connect(new GainNode(context, { gain: 0.5 })).connect(place);
  place.connect(to);
  // The echo goes on after the noise itself
  const end = new ConstantSourceNode(context, { offset: 0 });
  end.connect(place);
  end.start();
  end.stop(context.currentTime + lastsSeconds + 2);
  end.onended = () => place.disconnect();
  return into;
}

/** Somebody clears their throat, twice and as quietly as they can. */
function throat(context: BaseAudioContext, to: AudioNode, at: number) {
  for (const [late, long, loud, pitch] of [[0, 0.24, 0.8, 118], [0.34, 0.36, 1, 104]] as const) {
    const from = at + late;
    const shape = [[0.03, loud], [long * 0.6, loud * 0.5], [long, 0]] as const;
    for (const [frequency, part] of [[520, 1], [1150, 0.6], [2400, 0.25]] as const) {
      breath(context, to, from, [{ frequency, Q: 3 }], shape.map(([seconds, level]) => [seconds, level * part * 1.6]));
    }
    // A bit of voice is in it, and it's rough
    const voice = new OscillatorNode(context, { type: "sawtooth", frequency: pitch });
    const level = new GainNode(context, { gain: SILENT });
    voice.frequency.linearRampToValueAtTime(pitch * 0.8, from + long);
    voice.connect(new BiquadFilterNode(context, { type: "bandpass", frequency: 480, Q: 1.2 })).connect(level).connect(to);
    level.gain.setValueAtTime(SILENT, from);
    for (const [seconds, high] of shape) level.gain.linearRampToValueAtTime(Math.max(SILENT, high * 0.3), from + seconds);
    voice.start(from);
    voice.stop(from + long);
    voice.onended = () => level.disconnect();
  }
}

/** Somebody looks up in the program how long this takes. */
function program(context: BaseAudioContext, to: AudioNode, at: number) {
  const shape: [number, number][] = [];
  for (let seconds = 0.03; seconds < 1.1; seconds += 0.02 + Math.random() * 0.05) {
    // The page lifts, and then it turns
    const loud = seconds < 0.45 ? 0.6 : seconds < 0.6 ? 0.2 : 1.2;
    shape.push([seconds, loud * Math.random()], [seconds + 0.008, loud * 0.05]);
  }
  breath(context, to, at, [{ type: "highpass", frequency: 1800, Q: 0.5 }, { type: "lowpass", frequency: 7000, Q: 0.5 }], [...shape, [1.3, 0]]);
}

/** An old wooden chair sticks and slips a few dozen times, faster and faster. */
function chair(context: BaseAudioContext, to: AudioNode, at: number) {
  const long = 0.75;
  const slips = new OscillatorNode(context, { type: "sawtooth", frequency: 34 });
  slips.frequency.setValueAtTime(34, at);
  slips.frequency.linearRampToValueAtTime(88, at + long * 0.7);
  slips.frequency.linearRampToValueAtTime(60, at + long);
  const level = new GainNode(context, { gain: SILENT });
  level.gain.setValueAtTime(SILENT, at);
  level.gain.linearRampToValueAtTime(1, at + 0.12);
  level.gain.linearRampToValueAtTime(0.6, at + long * 0.75);
  level.gain.linearRampToValueAtTime(SILENT, at + long);
  for (const [frequency, part] of [[640, 1.6], [1180, 1.1], [1900, 0.5]] as const) {
    slips.connect(new BiquadFilterNode(context, { type: "bandpass", frequency, Q: 9 })).connect(new GainNode(context, { gain: part })).connect(level);
  }
  level.connect(to);
  slips.start(at);
  slips.stop(at + long);
  slips.onended = () => level.disconnect();
}

const STIRS = { throat: [throat, -0.5, 0.8], program: [program, 0.6, 1.4], chair: [chair, 0.15, 0.8] } as const;

export function stirs(what: keyof typeof STIRS) {
  const [make, side, long] = STIRS[what];
  return (context: BaseAudioContext, to: AudioNode) => make(context, farBack(context, to, side, long), context.currentTime);
}

const CLAPS_FOR = 7;

/** A small hall claps: everybody in their own time, and one after the other they stop. */
export function clapping(rate: number, random: () => number = Math.random): Float32Array<ArrayBuffer> {
  const samples = new Float32Array(Math.round(rate * (CLAPS_FOR + 0.3)));
  for (let person = 0; person < 45; person++) {
    const every = 0.19 + random() * 0.09;
    const until = CLAPS_FOR * (0.5 + 0.5 * random());
    const loud = 0.25 + random() * 0.75;
    // Hands sound higher or lower, by how they're held
    const turn = (2 * Math.PI * (700 + random() * 1100)) / rate;
    const fades = Math.exp(-1 / (rate * 0.004));
    const a = 2 * fades * Math.cos(turn);
    const b = -fades * fades;
    for (let at = 0.05 + random() ** 2 * 0.9; at < until; at += every * (0.94 + random() * 0.12)) {
      const from = Math.floor(at * rate);
      const tired = loud * Math.min(1, (until - at) / 1.5 + 0.25);
      let one = 0;
      let two = 0;
      for (let i = 0; i < rate * 0.03 && from + i < samples.length; i++) {
        const hit = i < rate * 0.006 ? (random() * 2 - 1) * tired : 0;
        const next = hit + a * one + b * two;
        two = one;
        one = next;
        samples[from + i] += next;
      }
    }
  }
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  if (peak > 0) for (let i = 0; i < samples.length; i++) samples[i] /= peak;
  return samples;
}

export function applause(context: BaseAudioContext, to: AudioNode) {
  const into = farBack(context, to, 0, CLAPS_FOR);
  // From everywhere around: each side has its own people
  const buffer = context.createBuffer(2, Math.round(context.sampleRate * (CLAPS_FOR + 0.3)), context.sampleRate);
  for (const channel of [0, 1]) buffer.copyToChannel(clapping(context.sampleRate), channel);
  const source = new AudioBufferSourceNode(context, { buffer });
  source.connect(into);
  source.start();
}
