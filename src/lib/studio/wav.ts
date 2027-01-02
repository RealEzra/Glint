/** An empty sound file in 16 bits, for the left and right ear. The samples begin after 44 bytes. */
export function makeWav(samples: number, rate: number): ArrayBuffer {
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
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, bytes, true);
  return wav;
}

/** A finished file. `gain` makes it as loud as it should be. */
export function toWav([left, right]: readonly Float32Array[], rate: number, gain = 1): ArrayBuffer {
  const wav = makeWav(left.length, rate);
  const out = new Int16Array(wav, 44);
  const sample = (v: number) => Math.round(Math.max(-1, Math.min(1, v * gain)) * 32767);
  for (let i = 0; i < left.length; i++) {
    out[i * 2] = sample(left[i]);
    out[i * 2 + 1] = sample(right[i]);
  }
  return wav;
}

export const peakOf = (sides: readonly Float32Array[]): number => sides.reduce((most, side) => side.reduce((m, v) => Math.max(m, Math.abs(v)), most), 0);
