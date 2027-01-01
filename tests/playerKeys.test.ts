import { expect, test } from "bun:test";
import { comboAction, isKeyTaken, keyAction, keyLabel, noteFocus, PLAYER_KEYS, playerKeys, WIDGET_KEYS } from "../src/lib/playerKeys";

/** An event on an element that is, or sits inside, something matching `inside`. */
const press = (key: string, inside = "", byKeyboard = true, extra = {}) => {
  const place = { matches: () => byKeyboard } as unknown as HTMLElement;
  noteFocus(place);
  // A key press makes the browser show focus on clicked buttons too
  place.matches = () => true;
  const closest = (selector: string) => (selector.split(", ").includes(inside) ? place : null);
  return { key, target: { closest }, ...extra } as unknown as KeyboardEvent;
};

test("the player gets keys that nothing else uses", () => {
  expect(isKeyTaken(press(" "))).toBe(false);
  expect(isKeyTaken(press("l", "button"))).toBe(false);
  expect(isKeyTaken({ key: " ", target: {} } as unknown as KeyboardEvent)).toBe(false);
});

test("Space and Enter press the focused button, but not one that was clicked", () => {
  for (const key of [" ", "Enter"]) {
    expect(isKeyTaken(press(key, "button"))).toBe(true);
    expect(isKeyTaken(press(key, "button", false))).toBe(false);
  }
  // Only Enter opens links
  expect(isKeyTaken(press("Enter", "a[href]"))).toBe(true);
  expect(isKeyTaken(press(" ", "a[href]"))).toBe(false);
});

test("typing, menus, dialogs and other shortcuts keep every key", () => {
  for (const place of ["input", "textarea", "[role='menu']", "[role='dialog'][data-state]:not(.ambient-shell)"]) {
    expect(isKeyTaken(press("m", place))).toBe(true);
  }
  expect(isKeyTaken(press("l", "", true, { ctrlKey: true }))).toBe(true);
  expect(isKeyTaken(press(" ", "", true, { defaultPrevented: true }))).toBe(true);
});

test("the listed keys are the ones that run", () => {
  expect(keyAction(PLAYER_KEYS, "L")).toBe("lyrics");
  expect(keyAction(PLAYER_KEYS, "?")).toBe("help");
  expect(keyAction(PLAYER_KEYS, "Escape")).toBeUndefined();
  expect(keyAction(WIDGET_KEYS, "ArrowUp")).toBe("louder");
  expect(playerKeys(true).map((k) => k.id)).toEqual(["play", "back", "forward", "mute", "help"]);
  expect(keyAction(playerKeys(true), "l")).toBeUndefined();
  const withMod = (k: { key: string; mod?: string }) => `${k.mod ?? ""} ${k.key}`;
  for (const keys of [PLAYER_KEYS, WIDGET_KEYS]) expect(new Set<string>(keys.map(withMod)).size).toBe(keys.length);
});

test("the arrows seek, except where they already do something", () => {
  expect(keyAction(PLAYER_KEYS, "ArrowLeft")).toBe("back");
  expect(keyAction(PLAYER_KEYS, "ArrowRight")).toBe("forward");
  expect(isKeyTaken(press("ArrowRight"))).toBe(false);
  // A clicked button keeps focus, and the arrows do nothing on it
  expect(isKeyTaken(press("ArrowLeft", "button"))).toBe(false);
  for (const place of ["[role='slider']", "[role='tab']", "[role='menu']", "[role='listbox']", "[role='radiogroup']", "[role='combobox']", "input", "select"]) {
    expect(isKeyTaken(press("ArrowLeft", place))).toBe(true);
    expect(isKeyTaken(press("ArrowRight", place))).toBe(true);
  }
  // Those controls don't use letters
  expect(isKeyTaken(press("m", "[role='slider']"))).toBe(false);
});

test("keys with Ctrl, Command or Alt", () => {
  const none = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, defaultPrevented: false };
  const run = (key: string, held: Partial<typeof none>, mac = false) => comboAction(PLAYER_KEYS, { ...none, key, ...held }, mac);
  expect(run("k", { ctrlKey: true })).toBe("search");
  expect(run("K", { ctrlKey: true })).toBe("search");
  expect(run("k", { metaKey: true }, true)).toBe("search");
  // Ctrl+K deletes to the end of the line on a Mac
  expect(run("k", { ctrlKey: true }, true)).toBeUndefined();
  expect(run("ArrowLeft", { altKey: true })).toBe("pageBack");
  expect(run("ArrowRight", { altKey: true })).toBe("pageForward");
  expect(run("k", {})).toBeUndefined();
  expect(run("k", { ctrlKey: true, altKey: true })).toBeUndefined();
  expect(run("k", { ctrlKey: true, shiftKey: true })).toBeUndefined();
  expect(run("k", { ctrlKey: true, defaultPrevented: true })).toBeUndefined();
  // Without the extra key they don't run
  expect(keyAction(PLAYER_KEYS, "k")).toBeUndefined();
  expect(keyLabel({ label: "K", mod: "main" }, false)).toBe("Ctrl+K");
  expect(keyLabel({ label: "←", mod: "alt" }, true)).toBe("⌥←");
  expect(keyLabel({ label: "Space" }, true)).toBe("Space");
});
