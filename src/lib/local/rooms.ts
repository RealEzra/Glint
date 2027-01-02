/** Noise that dies away, which sounds like a room when songs are played through it. */
export function roomSound(context: BaseAudioContext): AudioBuffer {
  const length = Math.round(context.sampleRate * 2.4);
  const buffer = context.createBuffer(2, length, context.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
  }
  return buffer;
}
