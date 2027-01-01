import { expect, test } from "bun:test";
import { appFiles, clockSpot, driftAt, DRIFT_MAX, inLines, isTvBrowser, moveInRows, readTvPrefs, TV_DEFAULTS, tvKey, tvParams, tvSearch, tvStage } from "../src/lib/tv";

test("reads saved TV settings and ignores anything else", () => {
  for (const bad of [undefined, null, "lyrics", 3, [], { layout: "x", light: "yes", idle: 1, jukeboxQr: "yes" }]) expect(readTvPrefs(bad)).toEqual(TV_DEFAULTS);
  expect(readTvPrefs({ layout: "lyrics", light: true, idle: "sleep", extra: 1 })).toEqual({ layout: "lyrics", light: true, idle: "sleep" });
  expect(readTvPrefs({ layout: "cover", light: false, idle: "clock", jukeboxQr: true })).toEqual({ layout: "cover", light: false, idle: "clock", jukeboxQr: true });
  expect(readTvPrefs({ layout: "cover", light: false, idle: "clock", jukeboxQr: false })).toEqual(TV_DEFAULTS);
});

test("the address gives the same settings back", () => {
  expect(tvSearch(TV_DEFAULTS)).toBe("?mode=tv");
  expect(tvParams("?mode=tv")).toEqual({});
  expect(tvParams(tvSearch({ layout: "visualizer", light: true }))).toEqual({ layout: "visualizer", light: true });
  expect(tvParams("?layout=<b>&light=0")).toEqual({ light: false });
  // Older addresses have this, but the jukebox belongs to the computer now
  expect(tvParams("?mode=tv&jukebox=1")).toEqual({});
});

test("knows TV browsers from computers and phones", () => {
  for (const ua of [
    "Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.5359.211 Safari/537.36 WebAppManager",
    "Mozilla/5.0 (SMART-TV; LINUX; Tizen 8.0) AppleWebKit/537.36 (KHTML, like Gecko) 108.0.5359.1/8.0 TV Safari/537.36",
    "Mozilla/5.0 (Linux; Android 9; AFTKA) AppleWebKit/537.36 (KHTML, like Gecko) Silk/108.4 like Chrome/108 Safari/537.36",
  ]) expect(isTvBrowser(ua)).toBe(true);
  for (const ua of [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
    "Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  ]) expect(isTvBrowser(ua)).toBe(false);
});

test("dims after a minute of pause, then shows the clock", () => {
  const paused = { hasTrack: true, isPlaying: false };
  expect(tvStage({ ...paused, quietMs: 59_000 })).toBe("on");
  expect(tvStage({ ...paused, quietMs: 60_000 })).toBe("dim");
  expect(tvStage({ ...paused, quietMs: 600_000 })).toBe("idle");
  expect(tvStage({ hasTrack: true, isPlaying: true, quietMs: 9e9 })).toBe("on");
  // A moment without a song between two of them isn't the end
  expect(tvStage({ hasTrack: false, isPlaying: false, quietMs: 1000 })).toBe("on");
  expect(tvStage({ hasTrack: false, isPlaying: true, quietMs: 5000 })).toBe("idle");
});

test("everything keeps moving, but stays inside the margin", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const [drift, clock] = [driftAt(i), clockSpot(i)];
    expect(Math.max(Math.abs(drift.x), Math.abs(drift.y))).toBeLessThanOrEqual(DRIFT_MAX);
    expect(Math.min(clock.x, clock.y)).toBeGreaterThanOrEqual(0);
    expect(Math.max(clock.x, clock.y)).toBeLessThan(1);
    seen.add(`${Math.floor(clock.x * 5)},${Math.floor(clock.y * 5)}`);
  }
  expect(seen.size).toBe(25);
});

test("understands remotes that send names or only numbers", () => {
  expect(tvKey({ key: "Enter", keyCode: 13 })).toBe("ok");
  expect(tvKey({ key: "Unidentified", keyCode: 461 })).toBe("back");
  expect(tvKey({ key: "XF86Back", keyCode: 10009 })).toBe("back");
  expect(tvKey({ key: "", keyCode: 415 })).toBe("play");
  expect(tvKey({ key: "a", keyCode: 65 })).toBeNull();
});

test("arrows move between rows of different lengths and stop at the ends", () => {
  const rows = [3, 1, 4];
  expect(moveInRows(rows, { row: 0, col: 2 }, "right")).toEqual({ row: 0, col: 2 });
  expect(moveInRows(rows, { row: 0, col: 0 }, "up")).toEqual({ row: 0, col: 0 });
  expect(moveInRows(rows, { row: 0, col: 2 }, "down")).toEqual({ row: 1, col: 0 });
  expect(moveInRows([3, 4], { row: 0, col: 2 }, "down")).toEqual({ row: 1, col: 3 });
  expect(moveInRows([3, 4], { row: 1, col: 3 }, "up")).toEqual({ row: 0, col: 2 });
});

test("a row of buttons that wraps is two rows for the arrows", () => {
  expect(inLines([10, 10, 60], (top) => top)).toEqual([[10, 10], [60]]);
  expect(inLines([10, 11, 10], (top) => top)).toHaveLength(1);
  expect(inLines([], (top: number) => top)).toEqual([]);
});

test("notices a new version from the names of its files", () => {
  const page = (id: string) => `<script type="module" src="/assets/index-${id}.js"></script>`;
  expect(appFiles(page("a_B-1"))).toBe("/assets/index-a_B-1.js");
  expect(appFiles(page("x"))).not.toBe(appFiles(page("y")));
  expect(appFiles("<p>starting</p>")).toBe("");
});
