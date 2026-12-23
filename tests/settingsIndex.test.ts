import { expect, test } from "bun:test";
import { searchSettings, SETTINGS_INDEX } from "../src/lib/settingsIndex";
import { SECTION_PREFS } from "../src/lib/settingsSections";
import { soloistStep } from "../src/lib/soloist/setupStep";
import { createWheelSkip } from "../src/lib/wheelSkip";

test("every result points at a row that exists", async () => {
  let source = "";
  for await (const file of new Bun.Glob("src/components/{settings,views}/*.tsx").scan(new URL("..", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1"))) {
    source += await Bun.file(new URL(`../${file.replaceAll("\\", "/")}`, import.meta.url)).text();
  }
  for (const { id } of SETTINGS_INDEX) if (id) expect(source).toContain(`id="${id}"`);
});

test("finds settings by other words, best matches first", () => {
  expect(searchSettings("hotkeys", "desktop")[0].label).toBe("Keyboard shortcuts");
  expect(searchSettings("lyrics", "desktop")[0].label).toContain("yrics");
  expect(searchSettings("  ", "desktop")).toEqual([]);
});

test("hides settings that don't exist on the platform", () => {
  expect(searchSettings("obs", "android")).toEqual([]);
  expect(searchSettings("full screen", "desktop")).toEqual([]);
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
