import { expect, test } from "bun:test";
import { searchSettings, SETTINGS_INDEX } from "../src/lib/settingsIndex";

test("every result points at a row that exists", async () => {
  const source = await Bun.file(new URL("../src/components/views/SettingsView.tsx", import.meta.url)).text();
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
