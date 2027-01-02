import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type Alarm, daysText, MIN_VOLUME, nextRing, readAlarm, riseLevel, RISE_MS, SNOOZE_MS, SNOOZED_RISE_MS, USUAL_ALARM, whenText } from "../src/lib/alarm/alarm";
import { type AlarmHost, Ring } from "../src/lib/alarm/ring";
import { fakeApp } from "./fakeApp";

const at = (day: number, hour: number, minute = 0) => new Date(2027, 0, day, hour, minute).getTime();
const MINUTE = 60_000;

describe("when it rings", () => {
  test("once, today or tomorrow", () => {
    expect(nextRing({ at: 7 * 60, days: [] }, at(4, 6))).toBe(at(4, 7));
    expect(nextRing({ at: 7 * 60, days: [] }, at(4, 7))).toBe(at(5, 7));
    expect(nextRing({ at: 0, days: [] }, at(31, 23, 59))).toBe(at(32, 0));
  });

  test("on the chosen days", () => {
    // January 4, 2027 is a Monday
    expect(nextRing({ at: 390, days: [1] }, at(4, 6))).toBe(at(4, 6, 30));
    expect(nextRing({ at: 390, days: [1] }, at(4, 8))).toBe(at(11, 6, 30));
    expect(nextRing({ at: 390, days: [1, 2, 3, 4, 5] }, at(8, 8))).toBe(at(11, 6, 30));
    expect(nextRing({ at: 390, days: [0, 6] }, at(4, 8))).toBe(at(9, 6, 30));
  });

  test("at the same time on the wall on every day of the year", () => {
    for (let day = 1; day <= 365; day++) {
      const ring = new Date(nextRing({ at: 7 * 60 + 15, days: [] }, new Date(2027, 0, day, 12).getTime()));
      expect([ring.getHours(), ring.getMinutes()]).toEqual([7, 15]);
      expect(ring.getDate()).toBe(new Date(2027, 0, day + 1).getDate());
    }
  });

  test("in words", () => {
    expect(whenText(at(4, 7), at(4, 6))).toStartWith("today at 7");
    expect(whenText(at(5, 7), at(4, 23))).toStartWith("tomorrow at 7");
    expect(whenText(at(9, 7), at(4, 23))).toStartWith("on Saturday at 7");
    expect([[], [0, 1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5], [0, 6], [3], [0, 1, 3]].map(daysText)).toEqual([
      "once", "every day", "on weekdays", "on weekends", "on Wednesdays", "on Mondays, Wednesdays and Sundays",
    ]);
  });
});

test("reads what was saved, also when it's damaged", () => {
  const alarm: Alarm = { on: true, at: 400, days: [1, 2], music: "p1", shuffle: true, volume: 35, lights: false, nextAt: 5 };
  expect(readAlarm(JSON.parse(JSON.stringify(alarm)))).toEqual(alarm);
  for (const broken of [null, 5, "x", [], { at: -3, volume: 900, days: "all", music: 4, nextAt: "soon" }]) expect(readAlarm(broken)).toEqual(USUAL_ALARM);
  // Without a time it could never ring, so it shouldn't say that it's on
  expect(readAlarm({ ...alarm, nextAt: null }).on).toBe(false);
  expect(readAlarm({ ...alarm, volume: 0 }).volume).toBe(USUAL_ALARM.volume);
  expect(readAlarm({ ...alarm, days: [9, 3, 3, -1] }).days).toEqual([3]);
  expect(MIN_VOLUME).toBeGreaterThan(0);
});

describe("ringing", () => {
  const ALARM: Alarm = { ...USUAL_ALARM, on: true, volume: 40, music: "p1" };
  let now = { playing: false, heard: false, volume: 80, repeat: "off" as "off" | "context" | "track", level: 1, lights: null as number | null, chime: null as number | null };
  let log: string[] = [];
  /** Whether there's music at all. */
  let works = true;
  let ring: Ring;
  const begin = () => {
    now.playing = works;
    now.heard = works;
  };
  const host: AlarmHost = {
    playing: () => now.playing,
    heard: () => now.heard,
    play: async () => {
      log.push(`play at ${now.level}`);
      begin();
    },
    pause: () => {
      log.push("pause");
      now.playing = now.heard = false;
    },
    resume: () => {
      log.push("resume");
      begin();
    },
    volume: () => now.volume,
    setVolume: (volume) => void (now.volume = volume),
    repeat: () => now.repeat,
    setRepeat: (repeat) => void (now.repeat = repeat),
    setLevel: (level) => void (now.level = level),
    lights: (ms) => void (now.lights = ms),
    chime: (loudness) => void (now.chime = loudness),
    show: () => {},
    onChange: () => {},
  };
  const kind = () => ring.state.kind;
  beforeEach(() => {
    now = { playing: false, heard: false, volume: 80, repeat: "off", level: 1, lights: null, chime: null };
    log = [];
    works = true;
    ring = new Ring(host);
  });

  test("gets slowly louder and never louder than chosen", async () => {
    await ring.start(ALARM, 0);
    // The first note is already quiet
    expect(log).toEqual(["play at 0.01"]);
    expect(now.lights).toBe(RISE_MS);
    let last = 0;
    for (let t = 0; t <= 20 * MINUTE; t += 1000) {
      ring.tick(t);
      const loud = now.volume * now.level;
      expect(loud).toBeGreaterThanOrEqual(last);
      expect(loud).toBeLessThanOrEqual(40);
      last = loud;
    }
    expect(last).toBe(40);
    expect(now.chime).toBeNull();
  });

  test("stop pauses and puts everything back", async () => {
    await ring.start(ALARM, 0);
    expect([now.volume, now.repeat]).toEqual([40, "context"]);
    ring.tick(MINUTE);
    ring.stop();
    expect(now).toEqual({ playing: false, heard: false, volume: 80, repeat: "off", level: 1, lights: null, chime: null });
    expect(kind()).toBe("off");
  });

  test("snoozes, then rises faster", async () => {
    await ring.start(ALARM, 0);
    ring.tick(MINUTE);
    ring.snooze(MINUTE);
    expect([now.playing, now.lights]).toEqual([false, null]);
    ring.tick(MINUTE + SNOOZE_MS - 1);
    expect(kind()).toBe("snoozing");
    ring.tick(MINUTE + SNOOZE_MS);
    expect([kind(), now.playing, now.lights]).toEqual(["ringing", true, SNOOZED_RISE_MS]);
    expect(now.level).toBe(0.01);
    ring.tick(MINUTE + SNOOZE_MS + SNOOZED_RISE_MS);
    expect(now.volume * now.level).toBe(40);
    ring.stop();
    expect(now.volume).toBe(80);
  });

  test("gets loud again after a snooze, also when the volume isn't the alarm's anymore", async () => {
    const afterSnooze = () => {
      ring.snooze(2 * MINUTE);
      const rings = 2 * MINUTE + SNOOZE_MS;
      const levels = [0, SNOOZED_RISE_MS / 2, SNOOZED_RISE_MS].map((ms) => {
        ring.tick(rings + ms);
        return now.level;
      });
      expect(levels[0]).toBe(0.01);
      expect(levels[1]).toBeGreaterThan(0.01);
      expect(levels[2]).toBe(1);
    };
    // Someone turned it up
    await ring.start(ALARM, 0);
    now.volume = 60;
    ring.tick(MINUTE);
    expect(now.level).toBe(1);
    afterSnooze();
    expect(now.volume).toBe(60);
    ring.stop();
    // The music was already on
    begin();
    await ring.start({ ...ALARM, music: "last" }, 0);
    ring.tick(MINUTE);
    expect(now.level).toBe(1);
    afterSnooze();
  });

  test("can be stopped while it snoozes, and doesn't return when someone plays something", async () => {
    await ring.start(ALARM, 0);
    ring.snooze(0);
    ring.stop();
    expect([kind(), now.volume]).toEqual(["off", 80]);
    await ring.start(ALARM, 0);
    ring.snooze(0);
    begin();
    ring.tick(SNOOZE_MS);
    expect([kind(), now.playing, now.level]).toEqual(["off", true, 1]);
  });

  test("pausing the music ends it", async () => {
    await ring.start(ALARM, 0);
    ring.tick(1000);
    now.playing = now.heard = false;
    ring.tick(2000);
    expect([kind(), now.volume, now.lights]).toEqual(["off", 80, null]);
  });

  test("a volume that someone sets stays", async () => {
    await ring.start(ALARM, 0);
    ring.tick(1000);
    now.volume = 15;
    ring.tick(2000);
    expect([now.volume, now.level]).toEqual([15, 1]);
    ring.stop();
    expect(now.volume).toBe(15);
  });

  test("keeping the music on doesn't change how loud it is", async () => {
    await ring.start(ALARM, 0);
    ring.tick(5 * MINUTE);
    const loud = now.volume * now.level;
    ring.keepPlaying(5 * MINUTE);
    expect([kind(), now.playing, now.level, now.repeat]).toEqual(["off", true, 1, "off"]);
    expect(Math.abs(now.volume - loud)).toBeLessThanOrEqual(0.5);
  });

  test("bells ring when there's no music", async () => {
    works = false;
    await ring.start(ALARM, 0);
    ring.tick(5000);
    expect(now.chime).toBeNull();
    ring.tick(10 * MINUTE);
    expect(now.chime).toBe(0.4);
    // A slow drive woke up after all
    works = true;
    begin();
    ring.tick(10 * MINUTE + 1000);
    expect(now.chime).toBeNull();
    ring.stop();
    expect(kind()).toBe("off");
  });

  test("bells ring when the music gets stuck, and stop when it goes on", async () => {
    await ring.start(ALARM, 0);
    ring.tick(5000);
    now.heard = false;
    ring.tick(16_000);
    expect(now.chime).toBeNull();
    ring.tick(18_000);
    expect(now.chime).toBeGreaterThan(0);
    now.heard = true;
    ring.tick(19_000);
    expect(now.chime).toBeNull();
  });

  test("gives up after an hour", async () => {
    await ring.start(ALARM, 0);
    ring.tick(59 * MINUTE);
    expect(kind()).toBe("ringing");
    ring.tick(61 * MINUTE);
    expect([kind(), now.playing]).toEqual(["off", false]);
  });

  test("music that's already on just goes on", async () => {
    begin();
    await ring.start({ ...ALARM, music: "last" }, 0);
    ring.tick(1000);
    expect([log.length, now.volume, now.level, kind()]).toEqual([0, 80, 1, "ringing"]);
  });

  test("stopping before the music is there keeps it quiet", async () => {
    const started = ring.start(ALARM, 0);
    ring.stop();
    await started;
    expect([kind(), now.playing, now.volume, now.level]).toEqual(["off", false, 80, 1]);
  });

  test("the rise starts at almost nothing", () => {
    expect([riseLevel(-5, 100), riseLevel(0, 100), riseLevel(50, 100), riseLevel(900, 100)]).toEqual([0.01, 0.01, 0.25, 1]);
  });
});

describe("the clock", () => {
  let store: typeof import("../src/store/alarmStore");
  let putBack = () => {};
  const saved = new Map<string, string>();
  const asked: [string, unknown][] = [];
  const state = () => store.useAlarmStore.getState();
  beforeAll(async () => {
    putBack = fakeApp(async (command, args) => {
      asked.push([command, args]);
      return null;
    }, {}, saved);
    store = await import("../src/store/alarmStore");
  });
  afterAll(() => putBack());
  const set = (patch: Partial<Alarm>) => store.useAlarmStore.setState({ alarm: { ...USUAL_ALARM, on: true, ...patch }, missedAt: null });

  test("rings once and is off then", () => {
    set({ nextAt: at(4, 7) });
    store.lookAtClock(at(4, 6, 59));
    expect(state().ringing.kind).toBe("off");
    store.lookAtClock(at(4, 7, 3));
    expect(state().ringing.kind).toBe("ringing");
    expect([state().alarm.on, state().alarm.nextAt]).toEqual([false, null]);
    // A computer that woke up for it stays awake, also for the snooze
    const awake = () => asked.filter(([command]) => command === "keep_awake").map(([, args]) => (args as { on: boolean }).on);
    state().snooze();
    expect(awake()).toEqual([true]);
    state().stop();
    expect(awake()).toEqual([true, false]);
  });

  test("rings again on the next day of the week", () => {
    set({ days: [1, 3], nextAt: at(4, 7) });
    store.lookAtClock(at(4, 7));
    expect([state().ringing.kind, state().alarm.on, state().alarm.nextAt]).toEqual(["ringing", true, at(6, 7)]);
    expect(asked.some(([command, args]) => command === "set_alarm" && (args as { at: number }).at === at(6, 7))).toBe(true);
    state().stop();
  });

  test("says that it was missed instead of ringing hours later", () => {
    set({ days: [1, 2], nextAt: at(4, 7) });
    store.lookAtClock(at(4, 9));
    expect([state().ringing.kind, state().missedAt, state().alarm.nextAt]).toEqual(["off", at(4, 7), at(5, 7)]);
  });

  test("changing it sets the next time and saves it", () => {
    set({ on: false, nextAt: null });
    state().change({ on: true, at: 400 });
    expect(state().alarm.nextAt).toBeGreaterThan(Date.now());
    expect(JSON.parse(saved.get("glint_alarm_v1")!).at).toBe(400);
    state().change({ on: false });
    expect(state().alarm.nextAt).toBeNull();
  });
});
