import { afterAll, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFound, SHELF, shelfOf, type Surprise } from "../src/lib/party/shelf";
import { fakeApp } from "./fakeApp";

const KEY = "glint_found_v1";
const saved = new Map([["glint_milestone_v1", "1000"]]);
const putBack = fakeApp(async () => null, {}, saved);
const { usePartyStore } = await import("../src/lib/party/partyStore");
const { Shelf } = await import("../src/components/settings/SurpriseShelf");
const { ShelfPicture } = await import("../src/components/party/ShelfPicture");
afterAll(putBack);

const page = (found: Surprise[]) => renderToStaticMarkup(createElement(Shelf, { found, onCall: () => {} })).replaceAll("&#x27;", "'");

test("someone who reached a milestone before there was a shelf finds only that on it", () => {
  expect(readFound(null, 0)).toEqual([]);
  expect(readFound(null, 100)).toEqual(["milestone"]);
  // From then on it's written down, so an old history that's imported later proves nothing
  expect(readFound("[]", 5000)).toEqual([]);
  expect(usePartyStore.getState().found).toEqual(["milestone"]);
  expect(saved.get(KEY)).toBe('["milestone"]');
});

test("damaged or newer data doesn't get in the way", () => {
  expect(readFound("{oops", 100)).toEqual([]);
  expect(readFound('{"a":1}', 0)).toEqual([]);
  expect(readFound('["luna","dragon",7,"luna","rain"]', 0)).toEqual(["luna", "rain"]);
});

test("each surprise is saved once, together with what another window saw", () => {
  const { meet } = usePartyStore.getState();
  meet("snow");
  meet("snow");
  expect(JSON.parse(saved.get(KEY)!)).toEqual(["milestone", "snow"]);
  saved.set(KEY, '["milestone","snow","rain"]');
  meet("luna");
  expect(JSON.parse(saved.get(KEY)!)).toEqual(["milestone", "snow", "rain", "luna"]);
  expect(usePartyStore.getState().found).toEqual(["milestone", "snow", "rain", "luna"]);
});

test("nothing is on the shelf before the first one, and then everything has its place once", () => {
  expect(shelfOf([])).toEqual([]);
  const shelf = shelfOf(["rain", "luna"]);
  expect(shelf.map((s) => s.item.id).slice(0, 2)).toEqual(["rain", "luna"]);
  expect(shelf.map((s) => s.isFound).lastIndexOf(true)).toBe(1);
  expect(new Set(shelf.map((s) => s.item.id)).size).toBe(SHELF.length);
  expect(shelf.length).toBe(SHELF.length);
});

test("the shelf calls pets with real buttons, and doesn't name what wasn't found", () => {
  const html = page(["snow", "luna"]);
  expect(html.match(/<button/g)?.length).toBe(2);
  expect(html).toContain("Call her over");
  for (const { name, hint } of SHELF.filter((s) => s.id !== "snow" && s.id !== "luna")) {
    expect(html).not.toContain(`>${name}<`);
    expect(html).toContain(hint);
  }
  expect(html.match(/Not found yet/g)?.length).toBe(SHELF.length - 2);
  expect(page([])).toBe("");
});

test("every surprise has a picture, and pictures are left out for screen readers", () => {
  for (const { id } of SHELF) expect(renderToStaticMarkup(createElement(ShelfPicture, { of: id }))).toStartWith(`<span aria-hidden="true" data-of="${id}"`);
  expect(renderToStaticMarkup(createElement(ShelfPicture, { of: null }))).not.toContain("data-of");
});

test("the dev tools unlock everything, and give back what was really found", async () => {
  const { lockAgain, unlockAll } = await import("../src/lib/party/partyStore");
  const { useAppStore } = await import("../src/store/appStore");
  const { isShelfFull } = await import("../src/lib/party/shelf");
  const { meet } = usePartyStore.getState();
  const before = [...usePartyStore.getState().found];
  expect(lockAgain()).toBe(false);

  unlockAll();
  // Twice doesn't take the unlocked ones for real ones
  unlockAll();
  expect(useAppStore.getState().partyFound).toBe(true);
  expect(isShelfFull([...usePartyStore.getState().found, "party"], { onPhone: false, still: false })).toBe(true);
  // The celebration comes, and has to come again once it's earned
  saved.set("glint_full_shelf_v1", "1");
  meet("dust");

  expect(lockAgain()).toBe(true);
  expect(usePartyStore.getState().found).toEqual([...before, "dust"]);
  expect(JSON.parse(saved.get(KEY)!)).toEqual([...before, "dust"]);
  expect(useAppStore.getState().partyFound).toBe(false);
  expect(saved.has("glint_full_shelf_v1")).toBe(false);
  expect(lockAgain()).toBe(false);
});

test("the pictures of a full shelf play the notes of the song's key, up three octaves and down again", async () => {
  const { noteAt } = await import("../src/lib/party/shelfTune");
  const { fits } = await import("../src/lib/studio/musicKey");
  for (let root = 0; root < 12; root++) {
    for (const minor of [false, true]) {
      const notes = SHELF.map((_, place) => noteAt({ root, minor }, place));
      expect(notes[0] % 12).toBe(root);
      expect(notes.every((note, i) => fits({ root, minor }, note) && (i === 0 || (i <= 21 ? note > notes[i - 1] : note < notes[i - 1])))).toBe(true);
      expect(notes[7]).toBe(notes[0] + 12);
      expect(notes[0]).toBeGreaterThanOrEqual(55);
      expect(Math.max(...notes)).toBeLessThan(108);
    }
  }
});
