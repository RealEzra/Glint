import { afterAll, beforeEach, expect, test } from "bun:test";
import { fakeApp } from "./fakeApp";

const saved = new Map<string, string>();
const rust = async (command: string) => (command === "load_playlists" ? { favorites: [], playlists: [] } : null);
const request = (result: unknown) => {
  const r: Record<string, unknown> = { result };
  setTimeout(() => { (r.onupgradeneeded as (() => void) | undefined)?.(); (r.onsuccess as (() => void) | undefined)?.(); });
  return r;
};
const store = { getAll: () => request([]), put: () => request(0), openCursor: () => request(null), getAllKeys: () => request([]), count: () => request(0) };
const transaction = () => {
  const t: Record<string, unknown> = { objectStore: () => store };
  setTimeout(() => (t.oncomplete as (() => void) | undefined)?.(), 5);
  return t;
};
const database = { transaction, objectStoreNames: { contains: () => true }, createObjectStore: () => store, close: () => {} };
let putBack = () => {};
/** Another start of Glint, with what's saved. */
const start = async () => {
  putBack();
  putBack = fakeApp(rust as never, { indexedDB: { open: () => request(database) }, IDBKeyRange: { lowerBound: (k: unknown) => k } }, saved);
  return {
    ...(await import("../src/lib/backup/backupFile")),
    ...(await import("../src/lib/backup/backup")),
    ...(await import("../src/lib/party/partyStore")),
    ...(await import("../src/lib/backup/ownData")),
    app: (await import("../src/store/appStore")).useAppStore,
    daily: (await import("../src/store/dailyStore")).useDailyStore,
    forYou: (await import("../src/store/forYouStore")).useForYouStore,
    alarm: (await import("../src/store/alarmStore")).useAlarmStore,
    extras: (await import("../src/store/extrasStore")).useExtrasStore,
  };
};
const put = (key: string, value: unknown) => saved.set(key, JSON.stringify(value));
const read = (key: string) => JSON.parse(saved.get(key) ?? "null");

beforeEach(() => saved.clear());
afterAll(() => putBack());

const sentences = [{ path: "/a.mp3", title: "A", artist: "B", album: "C", durationMs: 1000, id: "s1", words: [{ text: "hello", space: true, start: 100, end: 400 }], onBeat: false, pad: 2, createdAt: 9 }];
const day = (d: number, kind = "right") => ({ day: d, path: "/a.mp3", tries: [{ kind }] });
const fill = () => {
  put("glint_typing_v1", { "a|b": 90, "c|d": 40 });
  put("glint_foryou_v1", { best: { sound: { points: 50, right: 5, rounds: 10 } }, missed: [{ mode: "sound", song: "a|b", at: 5 }], closedRecap: 7, askedTransitions: true });
  put("glint_daily_v1", { today: day(100), lately: [{ day: 99, path: "/b.mp3", solved: true }], streak: 9, best: 12, wonDay: 100, past: ["x", "y"] });
  put("glint_found_v1", ["birthday", "silence"]);
  put("glint_milestone_v1", 1000);
  put("glint_alarm_v1", { on: true, at: 400, days: [1, 2], music: "favorites", shuffle: true, volume: 30, lights: false, nextAt: 5_000 });
  put("glint_ignored_apps_v1", ["Browser"]);
  put("glint_sentences_v1", sentences);
  put("glint_catch_v1", { "a|b": 70 });
};

test("best results, streaks, surprises and the alarm come back after Glint was installed again", async () => {
  fill();
  let glint = await start();
  const raw = glint.createBackup(await glint.collectBackup(), "0.9.0");
  saved.clear();
  glint = await start();
  const backup = glint.parseBackup(raw, "0.9.0");
  expect(glint.backupContents(backup)).toEqual(["1 sentence", "4 best results", "2 found surprises"]);
  await glint.restoreBackup(backup, true);
  expect(read("glint_typing_v1")).toEqual({ "a|b": 90, "c|d": 40 });
  expect(glint.forYou.getState().best.sound?.points).toBe(50);
  expect(glint.forYou.getState().missed).toEqual([{ mode: "sound", song: "a|b", at: 5 }]);
  expect(glint.daily.getState()).toMatchObject({ streak: 9, best: 12, wonDay: 100 });
  expect(read("glint_catch_v1")).toEqual({ "a|b": 70 });
  expect(read("glint_sentences_v1")).toEqual(sentences);
  expect(glint.usePartyStore.getState().found).toEqual(["birthday", "silence"]);
  expect(glint.usePartyStore.getState().reached).toBe(1000);
  expect(glint.extras.getState().ignoredApps).toEqual(["Browser"]);
  // Switched off, so an old backup doesn't wake anyone
  expect(glint.alarm.getState().alarm).toMatchObject({ on: false, nextAt: null, at: 400, music: "favorites", volume: 30 });
});

test("what was done here since stays when it's better", async () => {
  fill();
  let glint = await start();
  const raw = glint.createBackup(await glint.collectBackup(), "0.9.0");
  saved.clear();
  put("glint_typing_v1", { "a|b": 95 });
  put("glint_foryou_v1", { best: { sound: { points: 70, right: 7, rounds: 10 } }, closedRecap: 9 });
  put("glint_daily_v1", { today: day(102), lately: [{ day: 99, path: "/b.mp3", solved: false }, { day: 101, path: "/c.mp3", solved: true }], streak: 2, best: 2, wonDay: 102, past: ["z"] });
  put("glint_found_v1", ["silence", "milestone"]);
  put("glint_alarm_v1", { on: true, at: 500, days: [], music: "last", volume: 50, nextAt: 9_000 });
  glint = await start();
  glint.app.getState().setPartyMode(true);
  await glint.restoreBackup(glint.parseBackup(raw, "0.9.0"), true);
  expect(read("glint_typing_v1")).toEqual({ "a|b": 95, "c|d": 40 });
  expect(read("glint_foryou_v1")).toMatchObject({ best: { sound: { points: 70 } }, closedRecap: 9 });
  // 9 days up to 100, and then 101 and 102
  expect(read("glint_daily_v1")).toEqual({ today: day(102), lately: [{ day: 99, path: "/b.mp3", solved: true }, { day: 100, path: "/a.mp3", solved: true }, { day: 101, path: "/c.mp3", solved: true }], streak: 11, best: 12, wonDay: 102, past: ["x", "y", "z"] });
  expect(read("glint_found_v1")).toEqual(["silence", "milestone", "birthday"]);
  expect(glint.alarm.getState().alarm).toMatchObject({ on: true, at: 500 });
  // The backup is from before Party mode was found
  expect(glint.app.getState().partyFound).toBe(true);
});

test("surprises that the dev tools unlocked aren't in a backup", async () => {
  put("glint_found_v1", ["silence"]);
  const glint = await start();
  glint.unlockAll();
  glint.app.getState().setPartyMode(true);
  expect(read("glint_found_v1").length).toBeGreaterThan(3);
  const data = await glint.collectBackup();
  expect(data.own?.found).toEqual(["silence"]);
  expect(data.settings).toMatchObject({ partyFound: false, partyMode: false });
  // And what comes back now was really found
  glint.restoreFound(["birthday", "party"], 0);
  glint.lockAgain();
  expect(read("glint_found_v1")).toEqual(["silence", "birthday"]);
  expect(glint.app.getState().partyFound).toBe(true);
});

test("damaged results in a backup are left out", async () => {
  const glint = await start();
  expect(glint.readOwnData({ typing: { a: 900, b: 5 }, quiz: { sound: { points: "x" } }, found: ["silence", "nobody", 4], reached: 3, alarm: "7:00", midi: 5, equalizers: [1], ignoredApps: [1, "", "App"] })).toMatchObject({
    typing: { b: 5 }, quiz: {}, found: ["silence"], reached: 0, alarm: null, midi: {}, ignoredApps: ["App"],
  });
  expect(glint.readOwnData(null)).toMatchObject({ typing: {}, found: [], alarm: null, studio: null });
});
