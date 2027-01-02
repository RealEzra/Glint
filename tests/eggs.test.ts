import { expect, test } from "bun:test";
import type { ListeningRecord } from "../src/lib/history/types";
import { AT_45, birthdayText, bringsRainbow, isHalloween, isLastCall, isSilence, justEnded, madeItToMorning, otherSpeed, yearsToday } from "../src/lib/party/eggs";
import { freeSky } from "../src/lib/party/freeSky";
import { canFind, isShelfFull, SHELF } from "../src/lib/party/shelf";
import { petNext } from "../src/lib/party/surprises";

const play = (playedAt: number, more: Partial<ListeningRecord> = {}): ListeningRecord => ({ trackId: "a", name: "A", artist: "B", durationMs: 200_000, playedAt, ...more });

test("the hidden track waits for the real end of the last song", () => {
  const before = { song: "a", isPlaying: true, positionMs: 199_000, durationMs: 200_000, upcoming: 0, sleeps: false };
  const now = { ...before, isPlaying: false, positionMs: 0 };
  expect(justEnded(before, now)).toBe(true);
  expect(justEnded(before, { ...now, positionMs: 200_000 })).toBe(true);
  // Paused in the middle, or right before the end
  expect(justEnded({ ...before, positionMs: 90_000 }, { ...now, positionMs: 90_000 })).toBe(false);
  expect(justEnded({ ...before, positionMs: 198_000 }, { ...now, positionMs: 196_000 })).toBe(false);
  // Another song comes, or whoever set the sleep timer wants silence
  expect(justEnded(before, { ...now, upcoming: 1 })).toBe(false);
  expect(justEnded({ ...before, sleeps: true }, now)).toBe(false);
  expect(justEnded(before, { ...now, song: "b" })).toBe(false);
});

test("knows 4′33″ in every way it's written, and nothing else", () => {
  for (const title of ["4'33\"", "4′33″", "4’33”", "4'33", "4' 33\" (For Any Instrument)"]) expect(isSilence(title)).toBe(true);
  expect(isSilence("4:33", "John Cage")).toBe(true);
  expect(isSilence("Four Minutes, Thirty-Three Seconds", "John Cage")).toBe(true);
  for (const title of ["4:33", "4'331", "433", "Silence", "14'33\"", undefined]) expect(isSilence(title, "Somebody")).toBe(false);
});

test("a rainbow comes after the rain, not during it", () => {
  expect(bringsRainbow("Purple Rain", "Blue Sky")).toBe(true);
  expect(bringsRainbow("Purple Rain", "Set Fire to the Rain")).toBe(false);
  expect(bringsRainbow("Blue Sky", "Other Song")).toBe(false);
  expect(bringsRainbow(undefined, "Over the Rainbow")).toBe(true);
  expect(bringsRainbow("Purple Rain", undefined)).toBe(false);
});

test("Halloween is one evening and the night after it", () => {
  expect(isHalloween(new Date(2027, 9, 31, 17, 59))).toBe(false);
  expect(isHalloween(new Date(2027, 9, 31, 18))).toBe(true);
  expect(isHalloween(new Date(2027, 10, 1, 2, 59))).toBe(true);
  expect(isHalloween(new Date(2027, 10, 1, 3))).toBe(false);
});

test("the candle is for the first song Glint itself saw", () => {
  const began = new Date(2025, 4, 9, 22).getTime();
  const history = [play(new Date(2012, 0, 1).getTime(), { importId: 7 }), play(began), play(new Date(2026, 1, 1).getTime())];
  expect(yearsToday(history, new Date(2027, 4, 9, 8))).toBe(2);
  expect(yearsToday(history, new Date(2027, 4, 10))).toBe(0);
  expect(yearsToday(history, new Date(2025, 4, 9, 23))).toBe(0);
  expect(yearsToday([], new Date())).toBe(0);
  // A leap day moves to the next morning
  const leap = [play(new Date(2024, 1, 29, 12).getTime())];
  expect(yearsToday(leap, new Date(2025, 2, 1, 12))).toBe(1);
  expect(yearsToday(leap, new Date(2028, 1, 29, 12))).toBe(4);
  expect([birthdayText(1), birthdayText(3)]).toEqual(["A year of music with Glint. Thank you.", "3 years of music with Glint. Thank you."]);
});

test("the label switches between 33 and 45, and a mood gets its speed back", () => {
  expect(otherSpeed({ tempo: 1 }, null)).toEqual({ tempo: AT_45, pitchFollowsSpeed: true });
  expect(otherSpeed({ tempo: AT_45 }, null)).toEqual({ tempo: 1, pitchFollowsSpeed: false });
  expect(otherSpeed({ tempo: 0.85 }, "slowed").tempo).toBe(AT_45);
  expect(otherSpeed({ tempo: AT_45 }, "slowed")).toEqual({ tempo: 0.85, pitchFollowsSpeed: true });
});

test("only a night without a long break makes it to morning", () => {
  const dawn = new Date(2027, 5, 10, 5, 30);
  const night = Array.from({ length: 120 }, (_, i) => play(dawn.getTime() - (120 - i) * 200_000));
  expect(madeItToMorning(night, dawn)).toBe(true);
  expect(madeItToMorning(night, new Date(2027, 5, 10, 9))).toBe(false);
  // Somebody who got up early
  expect(madeItToMorning(night.slice(-10), dawn)).toBe(false);
  // Two hours of sleep in between
  expect(madeItToMorning(night.filter((_, i) => i < 30 || i > 70), dawn)).toBe(false);
  expect(madeItToMorning(night.map((p) => ({ ...p, importId: 1 })), dawn)).toBe(false);
  expect(madeItToMorning([], dawn)).toBe(false);
});

test("the shelf is full without what phones can't have", () => {
  const all = SHELF.map((s) => s.id);
  const computer = { onPhone: false, still: false };
  const phone = { onPhone: true, still: false };
  expect(isShelfFull(all, computer)).toBe(true);
  expect(isShelfFull(all.filter((id) => id !== "speed" && id !== "smile"), phone)).toBe(true);
  expect(isShelfFull(all.filter((id) => id !== "speed"), computer)).toBe(false);
  expect(isShelfFull(all.filter((id) => id !== "rain"), phone)).toBe(false);
  expect(canFind("speed", computer)).toBe(true);
});

test("the shelf is full without what needs motion, for people who want less of it", () => {
  const still = { onPhone: false, still: true };
  const calm = SHELF.map((s) => s.id).filter((id) => canFind(id, still));
  expect(calm).not.toContain("rainbow");
  expect(calm).toContain("newyear");
  expect(isShelfFull(calm, still)).toBe(true);
  expect(isShelfFull(calm, { onPhone: false, still: false })).toBe(false);
});

test("how much of the sky the cards leave free", () => {
  expect(freeSky([], 1000, 800)).toBe(1);
  expect(freeSky([{ left: 0, top: 0, right: 500, bottom: 800 }], 1000, 800)).toBe(0.5);
  // Two cards over each other only hide it once
  expect(freeSky([{ left: 0, top: 0, right: 500, bottom: 800 }, { left: 0, top: 0, right: 500, bottom: 400 }], 1000, 800)).toBe(0.5);
  expect(freeSky([{ left: 32, top: 97, right: 868, bottom: 571 }], 900, 640)).toBeLessThan(1 / 3);
});

test("pets nap while someone focuses, also with music, and get up for the break", () => {
  expect(petNext("sitting", true, true)?.mood).toBe("napping");
  expect(petNext("napping", true, true)).toBeNull();
  expect(petNext("napping", true, false)?.mood).toBe("waking");
});

test("last call is deep in a long night, before the last song", () => {
  const at = (hour: number, minute = 0, day = 9) => new Date(2027, 4, day, hour, minute);
  const night = (from: Date, to: Date) => {
    const plays: ListeningRecord[] = [];
    for (let time = from.getTime(); time < to.getTime(); time += 200_000) plays.push(play(time));
    return plays;
  };
  const long = night(at(23, 0, 8), at(2, 30));
  expect(isLastCall(long, 1, at(2, 30))).toBe(true);
  expect(isLastCall(long, 2, at(2, 30))).toBe(false);
  expect(isLastCall(long, 0, at(2, 30))).toBe(false);
  expect(isLastCall(night(at(23, 0, 8), at(1, 30)), 1, at(1, 30))).toBe(false);
  expect(isLastCall(night(at(23, 0, 8), at(4, 10)), 1, at(4, 10))).toBe(false);
  expect(isLastCall(night(at(0, 30), at(2, 30)), 1, at(2, 30))).toBe(false);
});
