/** Text fields under the on-screen keyboard. The page and the keyboard are stand-ins. */
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { coveredBy, followKeyboard } from "../src/lib/keyboardInset";

const open = { offsetTop: 0, height: 450 };

test("only a field under the keyboard has to move, and never out at the top", () => {
  expect(coveredBy({ top: 600, bottom: 640 }, open)).toBe(206);
  expect(coveredBy({ top: 420, bottom: 460 }, open)).toBe(26);
  // Seen already, also when Android moved the page itself
  expect(coveredBy({ top: 400, bottom: 440 }, open)).toBe(0);
  expect(coveredBy({ top: 600, bottom: 640 }, { offsetTop: 300, height: 450 })).toBe(0);
  // Scrolled away by hand, and one that's larger than what can be seen
  expect(coveredBy({ top: -80, bottom: -40 }, open)).toBe(0);
  expect(coveredBy({ top: 100, bottom: 900 }, open)).toBe(84);
  expect(coveredBy({ top: 10, bottom: 900 }, open)).toBe(0);
});

const real = new Map(["window", "document", "getComputedStyle"].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
const view = Object.assign(new EventTarget(), { scale: 1, offsetTop: 0, height: 800 });
const page = new EventTarget() as EventTarget & Record<string, unknown>;
let inset = "";
/** Where the field is, how far its page can still scroll, and what was asked of it. */
let top = 0;
let room = 0;
let scrolled: number[] = [];
let moved = 0;
const scroller = { scrollHeight: 2000, clientHeight: 700, parentElement: null, scrollBy: ({ top: by }: { top: number }) => {
  scrolled.push(by);
  top -= Math.min(by, room);
} };
const field = {
  parentElement: scroller,
  closest: () => field,
  getBoundingClientRect: () => ({ top, bottom: top + 40 }),
  scrollIntoView: () => void moved++,
};

beforeAll(() => {
  Object.assign(page, { documentElement: { style: { setProperty: (_: string, value: string) => (inset = value) } }, activeElement: field });
  for (const [key, value] of Object.entries({ window: { innerHeight: 800, visualViewport: view }, document: page, getComputedStyle: () => ({ overflowY: "scroll" }) })) {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  followKeyboard();
});
afterAll(() => {
  for (const [key, old] of real) {
    if (old) Object.defineProperty(globalThis, key, old);
    else delete (globalThis as Record<string, unknown>)[key];
  }
});
const keyboard = async (height: number, wait = 300) => {
  view.height = 800 - height;
  view.dispatchEvent(new Event("resize"));
  await new Promise((done) => setTimeout(done, wait));
};
beforeEach(async () => {
  page.activeElement = field;
  view.scale = 1;
  await keyboard(0, 0);
  [top, room, scrolled, moved] = [600, 1000, [], 0];
});

test("scrolls the page once, and leaves it to the person after that", async () => {
  await keyboard(200, 20);
  await keyboard(350);
  expect([inset, scrolled, top, moved]).toEqual(["350px", [206], 394, 0]);
  // Scrolled away by hand, with the keyboard still open
  top = 700;
  view.dispatchEvent(new Event("scroll"));
  await keyboard(340);
  expect(scrolled).toEqual([206]);
  // The next field
  page.dispatchEvent(new Event("focusin"));
  await new Promise((done) => setTimeout(done, 300));
  expect(scrolled).toEqual([206, 296]);
});

test("at the end of a page the visible part moves", async () => {
  room = 50;
  await keyboard(350);
  expect([scrolled, moved]).toEqual([[206], 1]);
});

test("does nothing without a covered text field, without a keyboard or while zoomed in", async () => {
  top = 200;
  await keyboard(350);
  await keyboard(0);
  top = 600;
  page.dispatchEvent(new Event("focusin"));
  page.activeElement = { closest: () => null };
  await keyboard(350);
  await keyboard(0);
  page.activeElement = field;
  view.scale = 2;
  await keyboard(350);
  expect([scrolled, moved, inset]).toEqual([[], 0, "0px"]);
});
