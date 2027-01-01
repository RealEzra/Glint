import { expect, test } from "bun:test";
import { makesOwnSound, searchSettings, SETTINGS_INDEX, SETTINGS_PAGES, settingsGroups } from "../src/lib/settingsIndex";
import { SECTION_PREFS } from "../src/lib/settingsSections";
import { soloistStep } from "../src/lib/soloist/setupStep";
import { createWheelSkip } from "../src/lib/wheelSkip";

test("every result points at a row that exists", async () => {
  let source = "";
  for await (const file of new Bun.Glob("src/components/{obs,settings,views}/*.tsx").scan(new URL("..", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1"))) {
    source += await Bun.file(new URL(`../${file.replaceAll("\\", "/")}`, import.meta.url)).text();
  }
  for (const { id } of SETTINGS_INDEX) if (id) expect(source).toContain(`id="${id}"`);
  // And every row can be found
  const found = new Set(SETTINGS_INDEX.flatMap((e) => [e.id, e.near]));
  expect([...source.matchAll(/ id="(setting-[\w-]+)"/g)].map((m) => m[1]).filter((id) => !found.has(id))).toEqual([]);
});

test("finds settings by other words, best matches first", () => {
  expect(searchSettings("hotkeys", "desktop")[0].label).toBe("Keyboard shortcuts");
  expect(searchSettings("lyrics", "desktop")[0].label).toContain("yrics");
  expect(searchSettings("  ", "desktop")).toEqual([]);
});

test("hides settings that don't exist on the platform", () => {
  expect(searchSettings("obs", "android")).toEqual([]);
  expect(searchSettings("full screen", "android").some((e) => e.only === "android")).toBe(true);
  expect(searchSettings("full screen", "desktop").some((e) => e.only === "android")).toBe(false);
});

test("finds both spellings of color", () => {
  expect(searchSettings("color", "desktop").length).toBeGreaterThan(1);
  expect(searchSettings("Colour", "desktop")).toEqual(searchSettings("color", "desktop"));
});

test("every page is listed once and can be searched for", () => {
  const pages = settingsGroups("desktop").flatMap((g) => g.pages.map((p) => p.id));
  expect(new Set(pages).size).toBe(pages.length);
  for (const page of SETTINGS_PAGES) {
    expect(pages.includes(page.id)).toBe(page.only !== "android");
    expect(SETTINGS_INDEX.some((e) => e.tab === page.id)).toBe(true);
  }
  // A phone never lists settings for a page it doesn't have
  const phone = new Set(settingsGroups("android").flatMap((g) => g.pages.map((p) => p.id)));
  for (const e of SETTINGS_INDEX) if (e.only !== "desktop") expect(phone.has(e.tab)).toBe(true);
});

test("each setting is reset by one section at most", () => {
  const all = Object.values(SECTION_PREFS).flat();
  expect(new Set(all).size).toBe(all.length);
  // Typed in or made by the person, so a section reset must leave them alone
  for (const key of ["soloistApiKey", "customVisualizers", "welcomeDone"] as const) expect(all).not.toContain(key);
});

test("one trackpad swipe skips one song, separate turns skip one each", () => {
  const skip = createWheelSkip();
  const swipe = Array.from({ length: 60 }, (_, i) => skip(12, 1000 + i * 16));
  expect(swipe.filter(Boolean)).toEqual(["next"]);
  expect(skip(-100, 3000)).toBe("previous");
  expect(skip(100, 3500)).toBe("next");
  expect(skip(0, 5000)).toBeNull();
});

test("Soloist always has one clear next step", () => {
  const base = { installed: false, binaryPath: "", running: false, pid: null, expired: false, lastError: null, logs: [], defaultDownloadUrl: "" };
  expect(soloistStep(base, false, false).action).toBe("download");
  expect(soloistStep({ ...base, installed: true }, false, false).title).toBe("Almost ready");
  expect(soloistStep({ ...base, installed: true }, false, true).action).toBe("start");
  expect(soloistStep({ ...base, installed: true, running: true }, false, true).title).toBe("Connecting");
  expect(soloistStep({ ...base, installed: true, running: true }, true, true).action).toBe("stop");
  expect(soloistStep({ ...base, installed: true, expired: true }, false, true).action).toBe("download");
  // Started outside Glint, so there's nothing for Glint to stop
  expect(soloistStep(null, true, false).action).toBe("none");
});

test("sound settings are there while nothing plays, and gone while another app does", () => {
  expect(makesOwnSound(true, true, false)).toBe(true);
  expect(makesOwnSound(false, false, true)).toBe(true);
  expect(makesOwnSound(false, true, true)).toBe(false);
  // Without any music of your own they'd never do anything
  expect(makesOwnSound(false, false, false)).toBe(false);
});
