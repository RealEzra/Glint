/** What a phone sends while someone plays with the effects on it. */
import { afterEach, expect, test } from "bun:test";
import { HandsSender, HOLD_MS, NotAllowed, SEND_MS } from "../src/lib/companion/phonePad";
import type { Hands, PadAnswer } from "../src/lib/companion/protocol";

const ANSWER: PadAnswer = { works: true, up: "echo", buildMs: 4000, cutting: false, pads: null, problem: "" };
let sent: Hands[] = [];
let sender: HandsSender | null = null;
const lost: boolean[] = [];
let refused = 0;

function open(send: () => Promise<PadAnswer>) {
  sent = [];
  lost.length = 0;
  refused = 0;
  sender = new HandsSender({
    send: (hands) => {
      sent.push(hands);
      return send();
    },
    onAnswer: () => {},
    onLost: (is) => lost.push(is),
    onNotAllowed: () => refused++,
  });
  return sender;
}
afterEach(() => sender?.stop());

test("only the newest place is sent, and never more often than the computer needs", async () => {
  const pad = open(async () => ANSWER);
  await Bun.sleep(5);
  const began = performance.now();
  for (let x = 0; performance.now() - began < 400; x++) {
    pad.touch({ x: x % 100, y: 5 });
    await Bun.sleep(1);
  }
  expect(sent.length).toBeGreaterThan(4);
  expect(sent.length).toBeLessThanOrEqual(400 / SEND_MS + 2);
  pad.touch({ x: -33, y: 7 });
  await Bun.sleep(SEND_MS + 30);
  expect(sent.at(-1)!.touch).toEqual({ x: -33, y: 7 });
});

test("nothing overtakes a slow message, and what's held is said again and again", async () => {
  let done: (answer: PadAnswer) => void = () => {};
  const pad = open(() => new Promise((ok) => (done = ok)));
  await Bun.sleep(5);
  pad.build(true);
  pad.touch({ x: 10, y: 10 });
  await Bun.sleep(SEND_MS * 2);
  expect(sent).toHaveLength(1);
  done(ANSWER);
  await Bun.sleep(SEND_MS + 20);
  expect(sent.slice(1)).toEqual([{ touch: { x: 10, y: 10 }, build: true, pad: null }]);
  done(ANSWER);
  await Bun.sleep(HOLD_MS + 40);
  expect(sent).toHaveLength(3);
});

test("a tap between two messages still arrives once, with a higher number each time", async () => {
  const pad = open(async () => ANSWER);
  await Bun.sleep(5);
  pad.press(3);
  pad.lift(3);
  await Bun.sleep(SEND_MS + 20);
  const first = sent.at(-1)!.pad!;
  expect(first).toMatchObject({ pad: 3, down: false });
  pad.press(3);
  // The finger before this one comes up last
  pad.lift(2);
  await Bun.sleep(SEND_MS + 20);
  expect(sent.at(-1)!.pad).toEqual({ pad: 3, tap: first.tap + 1, down: true });
  pad.letGo();
  await Bun.sleep(SEND_MS * 2 + 20);
  pad.touch({ x: 1, y: 1 });
  await Bun.sleep(SEND_MS + 20);
  expect(sent.at(-1)!.pad).toBeNull();
});

test("closing the page lets go at once, also while a message is on its way", async () => {
  const pad = open(() => new Promise(() => {}));
  pad.build(true);
  await Bun.sleep(5);
  expect(sent.at(-1)!.build).toBe(true);
  pad.stop();
  expect(sent.at(-1)).toEqual({ touch: null, build: false, pad: null });
});

test("it says when the computer is gone or doesn't allow it, and goes on when it's back", async () => {
  let gone = true;
  const pad = open(async () => {
    if (gone) throw new Error();
    return ANSWER;
  });
  await Bun.sleep(600);
  expect(lost).toEqual([true]);
  gone = false;
  await Bun.sleep(300);
  expect(lost.at(-1)).toBe(false);
  pad.stop();
  open(async () => {
    throw new NotAllowed();
  });
  await Bun.sleep(300);
  expect([refused, sent.length]).toEqual([1, 1]);
});
