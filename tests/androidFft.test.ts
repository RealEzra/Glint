import { describe, expect, test } from "bun:test";
import { androidFftToBands, decodeAndroidFrame } from "../src/lib/audio/androidFft";

const tone = (hz: number) => {
  const fft = new Int8Array(1024);
  const bin = Math.round(hz / (48_000 / 1024));
  fft[bin * 2] = 100;
  return fft;
};

describe("Android visualizer FFT", () => {
  test("silence gives zero levels", () => {
    expect(androidFftToBands(new Int8Array(1024), 48_000)).toEqual(new Array(16).fill(0));
  });

  test("tones land in the matching part of the spectrum", () => {
    const loudest = (hz: number) => {
      const bands = androidFftToBands(tone(hz), 48_000);
      return bands.indexOf(Math.max(...bands));
    };
    expect(loudest(60)).toBeLessThan(3);
    expect(loudest(1000)).toBeGreaterThan(6);
    expect(loudest(1000)).toBeLessThan(11);
    expect(loudest(10_000)).toBeGreaterThan(13);
  });

  test("decodes signed bytes and rejects empty frames", () => {
    const frame = decodeAndroidFrame(`48000,${btoa(String.fromCharCode(0, 255, 127, 128))}`);
    expect(frame).toEqual({ sampleRateHz: 48_000, fft: new Int8Array([0, -1, 127, -128]) });
    expect(decodeAndroidFrame("")).toBeNull();
  });
});
