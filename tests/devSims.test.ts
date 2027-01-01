import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { fakeApp } from "./fakeApp";

// The stores decide at their start what kind of window they're in
let restore: () => void;
let all: typeof import("../src/dev/sims/all");
let groups: typeof import("../src/dev/sims/types")["GROUPS"];
let simulating: typeof import("../src/lib/dev/simulating");
let clock: typeof import("../src/lib/clock");
let player: typeof import("../src/store/playerStore")["usePlayerStore"];
let scenarios: typeof import("../src/dev/scenarios");
const asked: string[] = [];

beforeAll(async () => {
  restore = fakeApp(async (command) => void asked.push(command));
  all = await import("../src/dev/sims/all");
  groups = (await import("../src/dev/sims/types")).GROUPS;
  simulating = await import("../src/lib/dev/simulating");
  clock = await import("../src/lib/clock");
  player = (await import("../src/store/playerStore")).usePlayerStore;
  scenarios = await import("../src/dev/scenarios");
});
afterEach(() => simulating.endAllSimulations());
afterAll(() => restore());

describe("the list of simulations", () => {
  test("has each one once, and something in every group", () => {
    const ids = all.SIMS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const group of groups) expect(all.SIMS.some((s) => s.group === group)).toBe(true);
    for (const { choices } of all.SIMS) if (choices) expect(new Set(choices.map((c) => c.id)).size).toBe(choices.length);
  });

  test("can show every surprise of the shelf", async () => {
    const { SHELF } = await import("../src/lib/party/shelf");
    for (const { id } of SHELF) expect(all.SIMS.some((s) => s.id === `surprise-${id}`)).toBe(true);
  });

  test("refuses what changes data while it's someone's own", async () => {
    const changing = all.SIMS.filter((s) => s.changesData);
    expect(changing.map((s) => s.id).sort()).toEqual(["data-empty", "data-history", "data-songs", "guest", "saving", "surprise-reset"]);
    for (const { id } of changing) await expect(all.runSim({ id })).rejects.toThrow("Switch to test data");
    expect(() => scenarios.fillLibrary(5)).toThrow("Switch to test data");
    await expect(scenarios.fillHistory(1)).rejects.toThrow("Switch to test data");
  });
});

describe("simulations that need something first", () => {
  test("a Jam follow-up starts the Jam itself", async () => {
    const { useJamStore } = await import("../src/store/jamStore");
    await all.runSim({ id: "jam-fill" });
    expect(useJamStore.getState().phase).toBe("on");
    await new Promise((done) => setTimeout(done, 50));
    expect(useJamStore.getState().members).toHaveLength(16);
  }, 12_000);

  test("one more player starts the game itself", async () => {
    const { answerQuiz } = await import("../src/lib/quiz/partyGame");
    await all.runSim({ id: "quiz-join" });
    const view = await answerQuiz({ player: null, screen: false, action: null });
    expect(view.on && view.players.map((p) => p.name)).toContain("Juno");
  }, 12_000);

  test("a game that's stopped right away doesn't go on unseen", async () => {
    const { answerQuiz } = await import("../src/lib/quiz/partyGame");
    const running = all.runSim({ id: "quiz-play" });
    await new Promise((done) => setTimeout(done, 100));
    simulating.endAllSimulations();
    await running;
    await new Promise((done) => setTimeout(done, 700));
    expect(await answerQuiz({ player: null, screen: false, action: null })).toEqual({ on: false });
  });

  test("songs without files aren't put on a tape", async () => {
    const { isMadeUp } = scenarios;
    expect(scenarios.madeUpLibrary(50, Date.now()).every(isMadeUp)).toBe(true);
    expect(isMadeUp({ path: "/Users/someone/Music/a.flac" })).toBe(false);
  });

  test("a music server's problem needs a music server", async () => {
    await expect(all.runSim({ id: "server" })).rejects.toThrow("No music server");
    expect(simulating.simulations()).toHaveLength(0);
  });

  test("what can't work here isn't in the list", async () => {
    // Only the demo in a browser can show the Android app
    expect(all.simList().some((s) => s.id === "android")).toBe(false);
    await expect(all.runSim({ id: "android" })).rejects.toThrow("doesn't work here");
    expect(all.simList().some((s) => s.id === "paired")).toBe(true);
  });
});

describe("made-up songs and dates", () => {
  test("New Year's Eve opens the Ambient player, and closes it again", async () => {
    const { useAppStore } = await import("../src/store/appStore");
    await all.runSim({ id: "date-newyear" });
    expect(useAppStore.getState().ambientOpen).toBe(true);
    simulating.endAllSimulations();
    expect(useAppStore.getState().ambientOpen).toBe(false);
    expect(clock.isCalendarMoved()).toBe(false);
  });

  test("a song plays, stays away from everything outside, and goes again", async () => {
    await all.runSim({ id: "song-no-cover" });
    expect(player.getState().track?.title).toBe("No Picture");
    expect(simulating.fakesMusic()).toBe(true);
    for (const what of ["scrobbles", "discord", "lights"] as const) expect(simulating.mayReach(what)).toBe(false);
    simulating.endAllSimulations();
    expect(player.getState().track).toBeNull();
    expect(simulating.mayReach("scrobbles")).toBe(true);
  });

  test("a day that's stopped while it opens brings nothing", async () => {
    const running = all.runSim({ id: "date-sunrise" });
    simulating.endAllSimulations();
    await running;
    expect(clock.isCalendarMoved()).toBe(false);
  });

  test("late at night has the night's greeting, also on January 1", async () => {
    const { lateAtNight } = await import("../src/dev/sims/dates");
    const { greeting } = await import("../src/lib/greeting");
    for (const day of [new Date(2027, 0, 1, 18), new Date(2027, 5, 10, 18)]) {
      expect(["Still up?", "Up late?", "One more song?"]).toContain(greeting(lateAtNight(day)));
    }
  });

  test("a date only moves the calendar", async () => {
    const before = Date.now();
    // Without a page, nothing can go dark, and it says so
    await expect(all.runSim({ id: "date-halloween" })).rejects.toThrow("didn't come");
    expect([clock.calendarNow().getMonth(), clock.calendarNow().getDate()]).toEqual([9, 31]);
    expect(Date.now() - before).toBeLessThan(5000);
    simulating.endAllSimulations();
    expect(clock.isCalendarMoved()).toBe(false);
  });

  test("the internet comes back when its simulation ends", async () => {
    const { network } = await import("../src/lib/dev/record");
    const { callRule } = await import("../src/lib/dev/rules");
    await all.runSim({ id: "offline" });
    expect(network.offline).toBe(true);
    await expect(callRule("ask_music_server", async () => 1)).rejects.toMatchObject({ kind: "offline" });
    // Glint's own files don't need the internet
    expect(await callRule("library_load", async () => 1)).toBe(1);
    await all.runSim({ id: "slow", value: "2000" });
    expect(network).toMatchObject({ offline: false, slowMs: 2000 });
    simulating.endAllSimulations();
    expect(network).toMatchObject({ offline: false, slowMs: 0 });
    expect(await callRule("ask_music_server", async () => 1)).toBe(1);
  });

  test("made-up lamps answer instead of the real ones", async () => {
    const { callRule } = await import("../src/lib/dev/rules");
    await all.runSim({ id: "lamps", value: "lost" });
    const real = async () => { throw new Error("A real lamp was asked"); };
    const lights = (await callRule("get_lights", real)) as unknown as { devices: { status: { state: string } }[] };
    expect(lights.devices[0].status.state).toBe("problem");
    for (const command of ["save_lights", "set_lights_song", "set_lights_bow", "set_lights_rise", "remove_light", "test_light"]) await callRule(command, real, { changes: lights, id: "x" });
  });
});

describe("made-up libraries", () => {
  const now = new Date(2027, 0, 1, 12).getTime();

  test("have the size that was asked for, and are the same each time", () => {
    const songs = scenarios.madeUpLibrary(20_000, now);
    expect(songs).toHaveLength(20_000);
    expect(new Set(songs.map((s) => s.path)).size).toBe(20_000);
    expect(new Set(songs.map((s) => s.artist)).size).toBe(500);
    expect(scenarios.madeUpLibrary(20_000, now)[12_345]).toEqual(songs[12_345]);
  });

  test("come with a history that's in order, never in the future, and without two plays at once", () => {
    const plays = scenarios.madeUpHistory(scenarios.madeUpLibrary(600, now), 5, now);
    expect(plays.length).toBeGreaterThan(8000);
    for (let i = 1; i < plays.length; i++) if (plays[i].playedAt <= plays[i - 1].playedAt) throw new Error(`Play ${i} is out of order`);
    expect(plays[plays.length - 1].playedAt).toBeLessThan(now);
    expect(now - plays[0].playedAt).toBeGreaterThan(4.9 * 365 * 86_400_000);
    expect(scenarios.madeUpHistory([], 5, now)).toEqual([]);
  });
});

test("a steady beat is found at the tempo that was chosen", async () => {
  const { steadyBeat } = await import("../src/dev/sims/sound");
  const { BeatTracker } = await import("../src/lib/audio/beat");
  for (const bpm of [90, 120, 150]) {
    const levels = steadyBeat(bpm);
    const tracker = new BeatTracker();
    for (let at = 0; at < 20_000; at += 1000 / 30) tracker.add(levels(at), at);
    expect(Math.abs((tracker.bpm ?? 0) - bpm)).toBeLessThanOrEqual(1);
  }
});

test("the panel can be clicked while a dialog is open", async () => {
  // Dialogs set `pointer-events: none` on the body, and the tools would get that from it
  const css = await Bun.file(new URL("../src/index.css", import.meta.url)).text();
  expect(css).toMatch(/\[data-glint-dev\] \{\s*pointer-events: auto;/);
});
