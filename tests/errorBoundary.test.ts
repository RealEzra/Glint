import { expect, test } from "bun:test";
import { mayRetry } from "../src/components/shared/ErrorBoundary";

test("a broken part tries again by itself once, and not over and over", () => {
  expect(mayRetry(null, 1000)).toBe(true);
  expect(mayRetry(1000, 2100)).toBe(false);
  expect(mayRetry(1000, 32_000)).toBe(true);
});
