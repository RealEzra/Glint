import { expect, test } from "bun:test";
import { jamPair, NO_PAIR, sharesEarphones, TOGETHER_MS, watchPair } from "../src/lib/party/earphones";

const MINUTE = 60_000;

/** Looks every ten seconds for so many minutes. */
function listen(watch: typeof NO_PAIR, pair: string | null, minutes: number, hearing = true) {
  for (let i = 0; i < minutes * 6; i++) watch = watchPair(watch, pair, hearing, watch.at + 10_000);
  return watch;
}

test("only two people are a pair, whoever came first", () => {
  expect(jamPair([{ id: 7 }, { id: 2 }])).toBe("2,7");
  expect(jamPair([{ id: 2 }, { id: 7 }])).toBe("2,7");
  expect([jamPair([]), jamPair([{ id: 1 }]), jamPair([{ id: 1 }, { id: 2 }, { id: 3 }])]).toEqual([null, null, null]);
});

test("they get their earphones after twenty minutes of music", () => {
  let watch = watchPair(NO_PAIR, "1,2", true, 1000);
  watch = listen(watch, "1,2", 19);
  // Silence doesn't count, and doesn't start over either
  watch = listen(watch, "1,2", 30, false);
  expect(sharesEarphones(watch)).toBe(false);
  watch = listen(watch, "1,2", 1);
  expect(sharesEarphones(watch)).toBe(true);
});

test("someone else starts from the beginning", () => {
  const long = listen(watchPair(NO_PAIR, "1,2", true, 0), "1,2", 25);
  expect(sharesEarphones(watchPair(long, null, true, long.at))).toBe(false);
  expect(sharesEarphones(watchPair(long, "1,3", true, long.at + 10_000))).toBe(false);
});

test("a computer that slept didn't listen", () => {
  const watch = watchPair(watchPair(NO_PAIR, "1,2", true, 0), "1,2", true, TOGETHER_MS * 2);
  expect(watch.heardMs).toBeLessThan(MINUTE);
});
