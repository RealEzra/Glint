const BAND_COUNT = 16;
const MIN_HZ = 45;
const MAX_HZ = 14_000;
const RANGE_DB = 42;

/**
 * Converts Android's Visualizer FFT into 16 log-spaced levels (0..1).
 * Byte layout: [DC, Nyquist, re1, im1, re2, im2, ...], each a signed 8-bit value.
 */
export function androidFftToBands(fft: Int8Array, sampleRateHz: number): number[] {
  const bins = fft.length / 2;
  const hzPerBin = sampleRateHz / fft.length;
  const magnitude = (bin: number) => Math.hypot(fft[bin * 2], fft[bin * 2 + 1]);

  return Array.from({ length: BAND_COUNT }, (_, i) => {
    const edge = (n: number) => MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, n / BAND_COUNT);
    const start = Math.min(bins - 1, Math.max(1, Math.round(edge(i) / hzPerBin)));
    const end = Math.min(bins, Math.max(start + 1, Math.round(edge(i + 1) / hzPerBin)));
    let peak = 0;
    for (let bin = start; bin < end; bin++) peak = Math.max(peak, magnitude(bin));
    if (peak < 1) return 0;
    const db = 20 * Math.log10(peak / 128);
    return Math.max(0, Math.min(1, (db + RANGE_DB) / RANGE_DB));
  });
}

/** Parses the bridge's "<sample rate>,<base64>" frame. */
export function decodeAndroidFrame(raw: string): { fft: Int8Array; sampleRateHz: number } | null {
  const comma = raw.indexOf(",");
  if (comma <= 0) return null;
  const sampleRateHz = Number(raw.slice(0, comma));
  if (!(sampleRateHz > 0)) return null;
  const binary = atob(raw.slice(comma + 1));
  return { fft: Int8Array.from(binary, (c) => c.charCodeAt(0)), sampleRateHz };
}
