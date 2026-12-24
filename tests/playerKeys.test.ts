import { expect, test } from "bun:test";
import { isKeyTaken, noteFocus } from "../src/lib/playerKeys";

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
  for (const place of ["input", "textarea", "[role='menu']", "[role='dialog'][data-state]"]) {
    expect(isKeyTaken(press("m", place))).toBe(true);
  }
  expect(isKeyTaken(press("l", "", true, { ctrlKey: true }))).toBe(true);
  expect(isKeyTaken(press(" ", "", true, { defaultPrevented: true }))).toBe(true);
});
