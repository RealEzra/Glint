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
