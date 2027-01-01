import { afterAll, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { heartShines, STAR_PATH } from "../src/lib/party/star";
import { fakeApp } from "./fakeApp";

const putBack = fakeApp(async () => null);
const { HeartStars } = await import("../src/components/party/HeartStars");
afterAll(putBack);

test("stars only fly for the song whose heart was pressed", () => {
  expect(heartShines("a", "a", true)).toBe(true);
  // The next song was already a favorite, or it became one somewhere else
  expect(heartShines(null, "a", true)).toBe(false);
  expect(heartShines("a", "b", true)).toBe(false);
  // Removed, or it couldn't be saved
  expect(heartShines("a", "a", false)).toBe(false);
  expect(heartShines(null, undefined, true)).toBe(false);
});

test("four stars fly in four directions, unseen by screen readers", () => {
  const html = renderToStaticMarkup(createElement(HeartStars, { onEnd: () => {} }));
  expect(html).toStartWith('<span aria-hidden="true"');
  expect(html.split(STAR_PATH).length - 1).toBe(4);
  const ways = [...html.matchAll(/--x:(-?[\d.]+)px;--y:(-?[\d.]+)px/g)].map(([, x, y]) => [Number(x), Number(y)]);
  expect(new Set(ways.map(([x, y]) => `${Math.sign(x)} ${Math.sign(y)}`)).size).toBe(4);
  for (const [x, y] of ways) expect(Math.hypot(x, y)).toBeCloseTo(20, 0);
});
