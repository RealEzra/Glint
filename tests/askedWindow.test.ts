import { afterEach, expect, jest, test } from "bun:test";
import { useWindowStore } from "../src/store/windowStore";

afterEach(() => void jest.useRealTimers());

test("a window that search asks for opens once, and only soon after", () => {
  jest.useFakeTimers();
  const { ask, take } = useWindowStore.getState();
  ask("sleep");
  expect([take("queue"), take("sleep"), take("sleep")]).toEqual([false, true, false]);
  ask("year");
  jest.advanceTimersByTime(5000);
  expect(take("year")).toBe(false);
});
