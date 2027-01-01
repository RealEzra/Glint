import { expect, test } from "bun:test";
import { TrackFinder } from "../src/lib/local/playlists";
import type { LocalTrack } from "../src/lib/local/types";
import { DEFAULT_SHORTCUTS, readShortcuts, shortcutFromEvent, shortcutLabel } from "../src/lib/shortcuts";
import { contrastRatio, hexLuminance, oklchLuminance, wantsDarkText } from "../src/lib/theme/contrast";

const press = (code: string, mods = "") => ({
  code,
  ctrlKey: mods.includes("c"),
  altKey: mods.includes("a"),
  shiftKey: mods.includes("s"),
  metaKey: mods.includes("m"),
});

test("a shortcut needs Ctrl, Alt or the system key, or a function key", () => {
  expect(shortcutFromEvent(press("KeyP", "ca"))).toBe("Ctrl+Alt+KeyP");
  expect(shortcutFromEvent(press("ArrowUp", "cs"))).toBe("Ctrl+Shift+ArrowUp");
  expect(shortcutFromEvent(press("F9"))).toBe("F9");
  expect(shortcutFromEvent(press("KeyP"))).toBeNull();
  expect(shortcutFromEvent(press("KeyP", "s"))).toBeNull();
  expect(shortcutFromEvent(press("ControlLeft", "c"))).toBeNull();
});

test("shortcuts read well, and stay clear of selecting text", () => {
  expect(shortcutLabel("Ctrl+Alt+ArrowRight")).toBe("Ctrl+Alt+→");
  expect(shortcutLabel("Ctrl+Digit1")).toBe("Ctrl+1");
  expect(shortcutLabel("Ctrl+Alt+Shift+Super+KeyP", true)).toBe("⌃⌥⇧⌘P");
  expect(shortcutLabel("Alt+ArrowLeft", true)).toBe("⌥←");
  const all = Object.values(DEFAULT_SHORTCUTS);
  expect(new Set(all).size).toBe(all.length);
  for (const keys of all) expect(keys).not.toContain("Ctrl+Shift+Arrow");
});

test("saved shortcuts keep removed ones and fill in missing ones", () => {
  expect(readShortcuts({ next: "", widget: "F8" })).toEqual({ ...DEFAULT_SHORTCUTS, next: "", widget: "F8" });
  expect(readShortcuts(undefined)).toEqual(DEFAULT_SHORTCUTS);
  expect(readShortcuts({ next: 5 })).toEqual(DEFAULT_SHORTCUTS);
});

test("button text is readable on every accent color", () => {
  expect(hexLuminance("#ffffff")).toBeCloseTo(1, 3);
  expect(oklchLuminance(1, 0, 0)).toBeCloseTo(1, 2);
  for (let hue = 0; hue < 360; hue += 5) {
    for (let l = 0.42; l <= 0.82; l += 0.02) {
      const color = oklchLuminance(l, 0.19, hue);
      const text = wantsDarkText(color) ? oklchLuminance(0.1, 0.01, hue) : 1;
      expect(contrastRatio(color, text)).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test("finds a played song in the library by name, artist and length", () => {
  const song = { path: "a.mp3", title: "Halo", artist: "Beyoncé", album: "", durationMs: 200_000 } as LocalTrack;
  const finder = new TrackFinder([song]);
  expect(finder.findSong("halo", "Beyonce", 201_000)).toBe(song);
  expect(finder.findSong("Halo", "Beyoncé", 260_000)).toBeNull();
  expect(finder.findSong("Halo", "Someone", 200_000)).toBeNull();
});
