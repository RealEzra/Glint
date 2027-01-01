import { expect, test } from "bun:test";
import { FrameLimiter, FrameMeter, type VisualizerFps } from "../src/lib/audio/frameStats";
import { audioRows, audioTier, tagRows, toCamelot, type TrackDetails } from "../src/lib/local/trackDetails";

/** Frames drawn in ten seconds on a screen with this refresh rate. */
function drawn(refresh: number, limit: VisualizerFps): number {
  const limiter = new FrameLimiter();
  let count = 0;
  for (let i = 1; i <= refresh * 10; i++) if (limiter.due((i * 1000) / refresh, limit)) count++;
  return count / 10;
}

test("the frame rate limit holds on every kind of screen", () => {
  for (const refresh of [60, 75, 120, 144, 165, 240]) {
    expect(drawn(refresh, "30")).toBeWithin(27, 31);
    expect(drawn(refresh, "60")).toBeWithin(54, 62);
    expect(drawn(refresh, "max")).toBe(refresh);
  }
});

test("the limiter doesn't rush to catch up after a pause", () => {
  const limiter = new FrameLimiter();
  limiter.due(0, "30");
  expect(limiter.due(60_000, "30")).toBe(true);
  expect(limiter.due(60_007, "30")).toBe(false);
});

test("measures the last second only", () => {
  const meter = new FrameMeter();
  expect(meter.read(0)).toBeNull();
  for (let i = 0; i <= 100; i++) meter.add(i * 20, 4, 640, 360);
  expect(meter.read(2000)).toEqual({ fps: 50, drawMs: 4, slowestMs: 20, width: 640, height: 360 });
  expect(meter.read(5000)).toBeNull();
});

test("song details leave out what the file doesn't say", () => {
  const file: TrackDetails = {
    format: "FLAC", bitrate: 911, sampleRate: 44_100, bitDepth: 16, channels: 2, size: 31_400_000,
    bpm: "128", key: "Am", genre: null, year: null, label: null, isrc: null, copyright: null, encoder: null, replayGain: null,
    credits: [{ role: "Composer", names: ["Ada", "Grace"] }],
  };
  expect(audioRows(file)).toEqual([
    ["Format", "FLAC"], ["Quality", "Lossless"], ["Bitrate", "911 kbps"], ["Sample rate", "44.1 kHz"], ["Bit depth", "16-bit"], ["Channels", "Stereo"], ["File size", "31.4 MB"],
  ]);
  expect(tagRows(file)).toEqual([["BPM", "128"], ["Key", "Am (8A)"]]);
});

test("derives Camelot keys and lossless/Hi-Res tiers", () => {
  expect(toCamelot("C minor")).toBe("5A");
  expect(toCamelot("F# major")).toBe("2B");
  expect(toCamelot("Am")).toBe("8A");
  expect(toCamelot("invalid")).toBeNull();

  const base: TrackDetails = {
    format: "FLAC", bitrate: 2400, sampleRate: 96_000, bitDepth: 24, channels: 2, size: 60_000_000,
    bpm: null, key: null, genre: null, year: null, label: null, isrc: null, copyright: null, encoder: null, replayGain: null, credits: [],
  };
  expect(audioTier(base)).toBe("Hi-Res Lossless");
  expect(audioTier({ ...base, sampleRate: 44_100, bitDepth: 16 })).toBe("Lossless");
  expect(audioTier({ ...base, format: "MP3", sampleRate: 44_100, bitDepth: null })).toBeNull();
});
