import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { nextCell } from "../src/hooks/useCellKeys";
import { sleepLabel } from "../src/hooks/useSleepLabel";

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

test("the keyboard's place shows on player buttons and slider handles in every style", () => {
  const rule = read("index.css").match(/:is\(([^{]*)\):focus-visible \{([^}]*)\}/);
  for (const part of [".glint-bar-btn", ".m3-play-fab", '[data-slot="slider-thumb"]']) expect(rule?.[1]).toContain(part);
  // The styles set shadows of their own, so only an outline is sure to be seen
  expect(rule?.[2]).toContain("outline: 2px solid var(--ring)");
  expect(read("styles/player-bars.css")).not.toMatch(/outline:\s*none/);
});

test("arrow keys move through a chart's cells and stop at its edges", () => {
  // A week of hours: right is the next hour, down the next day
  const move = (key: string, from: number) => nextCell(key, from, 7 * 24, 1, 24);
  expect([move("ArrowRight", 0), move("ArrowLeft", 5), move("ArrowDown", 3), move("ArrowUp", 27)]).toEqual([1, 4, 27, 3]);
  expect([move("ArrowLeft", 0), move("ArrowUp", 5), move("ArrowDown", 150), move("ArrowRight", 167)]).toEqual([0, 5, 150, 167]);
  expect([move("Home", 80), move("End", 80)]).toEqual([0, 167]);
  expect([move("Tab", 3), move(" ", 3), nextCell("ArrowDown", 3, 10, 1)]).toEqual([null, null, null]);
});

test("Retro Hi-Fi is dark from the first moment, also with Dark mode off", () => {
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const script = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("Before anything is drawn"))!;
  const startsDark = (prefs: object) => {
    let dark = true;
    const documentElement = { dataset: {}, style: { setProperty() {} }, classList: { toggle: (_: string, on: boolean) => (dark = on) } };
    const localStorage = { getItem: (key: string) => (key === "glint_companion_prefs_v1" ? JSON.stringify(prefs) : null) };
    new Function("document", "localStorage", "location", "window", script)({ documentElement }, localStorage, { search: "" }, {});
    return dark;
  };
  expect([startsDark({ theme: "light", uiStyle: "hifi" }), startsDark({ theme: "light", uiStyle: "glass" }), startsDark({ uiStyle: "glass" })]).toEqual([true, false, true]);
  // The setting alone doesn't say it, so everything else asks showsDark
  for (const file of ["MainShell.tsx", "hooks/useAccentColor.ts", "hooks/useStartBackground.ts", "components/layout/AppBackdrop.tsx", "components/library/CoverPage.tsx"]) {
    expect(read(file)).toContain("useAppStore(showsDark)");
    expect(read(file)).not.toMatch(/theme === "(dark|light)"/);
  }
});

test("what shows in light mode isn't drawn in white or in colors made for the dark", () => {
  for (const file of ["components/player/QueueList.tsx", "components/player/UpNextPanel.tsx"]) expect(read(file)).not.toMatch(/(border|bg)-white\//);
  expect(read("components/views/StatsView.tsx").match(/(?<!dark:)text-(violet|rose|amber|emerald)-[1-5]00/g)).toBeNull();
});

test("a light page covers more of the album's colors than a dark one", () => {
  const css = read("styles/immersion.css");
  const [dark, light] = [/^\.backdrop-veil \{([^}]*)\}/m, /:not\(\.dark\) \.backdrop-veil \{([^}]*)\}/].map((rule) => css.match(rule)![1].match(/\d+(?=%)/g)!.map(Number));
  expect(light.length).toBe(3);
  light.forEach((percent, i) => expect(percent).toBeGreaterThan(dark[i]));
});

test("a running sleep timer says how long is left", () => {
  expect(sleepLabel(null, false, 0)).toBeNull();
  expect(sleepLabel(30 * 60_000, false, 0)).toEqual({ short: "30m", full: "Sleep timer: pausing in 30:00" });
  expect(sleepLabel(61_000, false, 1000)?.short).toBe("1m");
  expect(sleepLabel(45_000, false, 30_000)?.short).toBe("15s");
  expect(sleepLabel(null, true, 0)?.short).toBe("End");
});
