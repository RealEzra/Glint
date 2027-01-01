import { expect, test } from "bun:test";
import { beatsLate, findBeat, type Grid, matchTempo, nudge, onsetsOf, waitForBeat } from "../src/lib/local/beatMatch";
import { OPEN_HIGH_PASS, OPEN_LOW_PASS } from "../src/lib/local/effects";
import { makeNoise } from "../src/lib/local/noises";
import { scratchedTo, turned } from "../src/lib/local/scratch";
import { keysFit, pickStyle, type SongFacts } from "../src/lib/local/transitionPick";
import { type Curve, gaplessPlan, makePlan, songPlayed, valueAt } from "../src/lib/local/transitionPlans";
import { scheduleMoves } from "../src/lib/local/transitionRun";
import type { PlayedStyle } from "../src/lib/local/transitions";

const STYLES: PlayedStyle[] = ["smooth", "sweep", "echo", "tape", "vinyl", "beat", "static"];
/** Follows the plan like the audio engine does, and says where that is at a moment. */
function follower() {
  const events: { at: number; value: number; line: boolean }[] = [];
  return {
    cancelScheduledValues: () => {},
    setValueAtTime: (value: number, at: number) => void events.push({ at, value, line: false }),
    linearRampToValueAtTime: (value: number, at: number) => void events.push({ at, value, line: true }),
    exponentialRampToValueAtTime: (value: number, at: number) => void events.push({ at, value, line: true }),
    where: (now: number) => {
      const next = events.findIndex(({ at }) => at > now);
      const [from, to] = [events[(next < 0 ? events.length : next) - 1], events[next]];
      return to?.line ? from.value + ((to.value - from.value) * (now - from.at)) / (to.at - from.at) : from.value;
    },
  };
}
const last = (curve: Curve) => curve[curve.length - 1];

test("curves move in straight lines and keep their ends", () => {
  const curve: Curve = [[100, 1], [200, 0]];
  expect([0, 100, 150, 200, 900].map((ms) => valueAt(curve, ms))).toEqual([1, 1, 0.5, 0, 0]);
  expect(songPlayed([[0, 1], [1000, 0]], 1000)).toBe(500);
  expect(songPlayed([[500, 1], [1000, 0]], 2000)).toBe(750);
  expect(songPlayed(undefined, 300)).toBe(300);
});

test("every plan silences the ending song and leaves the next one unchanged", () => {
  for (const style of STYLES) {
    for (const seconds of [0.5, 1, 3, 6, 12]) {
      for (const highs of [false, true]) {
        const { ending, starting, ms, startsAt } = makePlan(style, { seconds, highs, tempo: 0.95, waitMs: 120 });
        expect(last(ending.volume!)[1]).toBeCloseTo(0, 6);
        expect(startsAt).toBeLessThan(ms);
        const open = [[starting.volume, 1], [starting.lowPass, OPEN_LOW_PASS], [starting.highPass, OPEN_HIGH_PASS], [starting.rate, 1], [starting.echo, 0]] as const;
        for (const [curve, value] of open) if (curve) expect(last(curve)[1]).toBeCloseTo(value, 6);
        for (const curve of [...Object.values(ending), ...Object.values(starting)] as Curve[]) {
          expect(curve.every(([at], i) => i === 0 || at > curve[i - 1][0])).toBe(true);
          expect(last(curve)[0]).toBeLessThanOrEqual(ms + 0.001);
        }
      }
    }
  }
});

test("a plan starts early enough for the song to last until it's silent", () => {
  for (const style of STYLES) {
    for (const seconds of [1, 3, 6, 12]) {
      const { ending, leadMs } = makePlan(style, { seconds, waitMs: 400 });
      expect(leadMs).toBeGreaterThanOrEqual(songPlayed(ending.rate, last(ending.volume!)[0]) - 0.001);
    }
  }
  // A tape that stops needs less of the song than a crossfade
  expect(makePlan("tape", { seconds: 6 }).leadMs).toBeLessThan(6000);
  expect(gaplessPlan(250)).toMatchObject({ gapless: true, leadMs: 0, startsAt: 0 });
});

test("skipping by hand takes less than a second", () => {
  for (const style of STYLES.filter((s) => s !== "beat")) {
    const { ms, startsAt } = makePlan(style, { seconds: 12, quick: true, beatMs: 900 });
    expect(ms).toBeLessThan(1000);
    expect(startsAt).toBeLessThan(600);
  }
});

test("tempos match within 8 percent, also at double or half time", () => {
  expect(matchTempo(120, 124)).toBeCloseTo(120 / 124, 6);
  expect(matchTempo(70, 140)).toBe(1);
  expect(matchTempo(174, 88)).toBeCloseTo(87 / 88, 6);
  expect(matchTempo(120, 100)).toBeNull();
  expect([matchTempo(undefined, 120), matchTempo(120, 0), matchTempo(NaN, 120), matchTempo(999, 999)]).toEqual([null, null, null, null]);
});

test("finds the beat and lines both songs up", () => {
  const rate = 8000;
  const samples = Float32Array.from({ length: rate * 8 }, (_, i) => {
    const since = (i / rate - 0.2 + 5) % 0.5;
    return Math.sin(i) * Math.exp(-since * 40);
  });
  const onsets = onsetsOf(samples, rate, 0.01).map((strength, i) => ({ at: (i + 0.5) * 0.01, strength }));
  expect(Math.abs(findBeat(onsets, 120)! - 0.2)).toBeLessThan(0.02);
  expect(findBeat(onsets.map(({ at }) => ({ at, strength: 1 })), 120)).toBeNull();
  expect(findBeat([], 120)).toBeNull();

  const current: Grid = { bpm: 120, beatAt: 0.1, rate: 1 };
  const next: Grid = { bpm: 125, beatAt: 0.3, rate: 0.96 };
  const wait = waitForBeat(current, 50, next);
  expect(wait).toBeGreaterThanOrEqual(0);
  expect(wait).toBeLessThan(0.5);
  // Two seconds later, both are at the same place between two beats
  expect(beatsLate(current, 50 + wait + 2, next, 2 * 0.96)).toBeCloseTo(0, 6);
  expect(beatsLate(current, 50 + wait + 2.05, next, 2 * 0.96)).toBeCloseTo(0.05, 6);
  expect(nudge(0.05)).toBe(1.025);
  expect(nudge(-1)).toBe(0.975);
});

test("knows which keys fit", () => {
  expect(keysFit("C#m", "Dbm")).toBe(true);
  expect(keysFit("Am", "C")).toBe(true);
  expect(keysFit("Db", "Ab major")).toBe(true);
  expect(keysFit("8A", "9A")).toBe(true);
  // From 12 to 1 is one step
  expect(keysFit("E", "B")).toBe(true);
  expect(keysFit("C", "F#")).toBe(false);
  expect(keysFit("C", "")).toBeNull();
  expect(keysFit("?", "C")).toBeNull();
});

test("auto picks what suits the songs", () => {
  const song = (patch: Partial<SongFacts> = {}): SongFacts => ({ durationMs: 200_000, ...patch });
  expect(pickStyle(song({ bpm: 120, key: "Am" }), song({ bpm: 124, key: "C" }), "beat")).toBe("beat");
  expect(pickStyle(song({ bpm: 120, key: "C" }), song({ bpm: 124, key: "F#" }), null)).toBe("echo");
  expect(pickStyle(song({ bpm: 120 }), song({ bpm: 124 }), null, false)).not.toBe("beat");
  expect(pickStyle(song({ genre: "Classical", bpm: 120 }), song({ bpm: 120 }), null)).toBe("smooth");
  expect(pickStyle(song(), song({ durationMs: 30_000 }), null)).toBe("smooth");
  expect(pickStyle(song({ genre: "Hip-Hop" }), song(), null)).toBe("vinyl");
  expect(pickStyle(song({ genre: "Rock" }), song({ genre: "Pop" }), null)).toBe("static");
  for (const genre of ["", "House", "Rap", "Metal"]) {
    let before: PlayedStyle | null = null;
    for (let i = 0; i < 6; i++) {
      const style = pickStyle(song({ genre }), song({ genre: "Pop" }), before);
      expect(style).not.toBe(before!);
      before = style;
    }
  }
});

test("the noises are soft and don't click", () => {
  for (const kind of ["static", "backspin", "needle"] as const) {
    const noise = makeNoise(kind, 500, 48_000);
    expect(noise.length).toBe(24_000);
    expect(noise.every((v) => Math.abs(v) < 0.7)).toBe(true);
    expect(Math.abs(noise[0]) + Math.abs(noise[noise.length - 1])).toBeLessThan(0.02);
  }
});

test("a turn of the record is as long as at 33⅓", () => {
  expect(turned(170, -170)).toBe(20);
  expect(turned(-170, 170)).toBe(-20);
  expect(scratchedTo(10_000, 360, 60_000)).toBe(11_800);
  expect(scratchedTo(1000, -900, 60_000)).toBe(0);
  expect(scratchedTo(59_900, 360, 60_000)).toBe(60_000);
});

test("volumes wait for the beat before they move", () => {
  const plan = makePlan("beat", { seconds: 4, beatMs: 500, tempo: 1, waitMs: 400 });
  for (const moves of [plan.ending, plan.starting]) {
    const [volume, rest] = [follower(), follower()];
    scheduleMoves({ volume, lowPass: rest, highPass: rest, echo: rest } as unknown as Parameters<typeof scheduleMoves>[0], { volume: moves.volume }, 10);
    for (let ms = 0; ms <= plan.ms; ms += 37) expect(volume.where(10 + ms / 1000)).toBeCloseTo(valueAt(moves.volume!, ms), 6);
  }
});

test("a song that turns a little faster comes closer to the beat with every beat", () => {
  const current: Grid = { bpm: 124, beatAt: 0, rate: 1 };
  const next: Grid = { bpm: 118, beatAt: 0, rate: (124 / 118) * 1.025 };
  // Starts 0.1 s late, and makes up 2.5% of the time that passes
  const late = (seconds: number) => beatsLate(current, seconds, next, (seconds - 0.1) * next.rate);
  expect(late(0)).toBeCloseTo(0.1, 2);
  expect(late(2)).toBeCloseTo(0.05, 2);
  expect(late(4.1)).toBeCloseTo(0, 2);
});
