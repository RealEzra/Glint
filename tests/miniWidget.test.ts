import { expect, test } from "bun:test";
import { MINI_SIZES, miniBackgroundOpacity } from "../src/lib/miniWidget";
import { versionsInFeed } from "../worker/index";

test("the widget is more solid when nothing blurs the desktop behind it", () => {
  expect(miniBackgroundOpacity("auto", "clear")).toBeGreaterThan(miniBackgroundOpacity("auto", "blur"));
  expect(miniBackgroundOpacity("clear", "solid")).toBe(1);
  expect(miniBackgroundOpacity("solid", "blur")).toBe(1);
});

test("the widget starts at the same sizes as its window, and its menu sizes fit the window's limits", async () => {
  const rust = await Bun.file(new URL("../src-tauri/src/widget.rs", import.meta.url)).text();
  for (const [layout, sizes] of Object.entries(MINI_SIZES)) {
    const name = layout[0].toUpperCase() + layout.slice(1);
    const row = rust.match(new RegExp(`Layout::${name} => \\[(.*)\\],`))![1];
    const [w, h, minW, minH, maxW, maxH] = [...row.matchAll(/[\d.]+/g)].map(Number);
    expect(sizes.medium).toEqual([w, h]);
    for (const [sw, sh] of [sizes.small, sizes.large]) {
      expect(sw >= minW && sw <= maxW && sh >= minH && sh <= maxH).toBe(true);
    }
  }
});

test("finds the newest release in GitHub's feed", () => {
  const feed = ["v0.3.0", "v0.2.0", "v0.10.0-dev.2", "v0.10.0-dev.10", "v0.10.0", "nightly"]
    .map((tag) => `<link href="https://github.com/RealEzra/Glint/releases/tag/${tag}"/>`)
    .join("\n");
  expect(versionsInFeed(feed, false)).toEqual(["0.10.0", "0.3.0", "0.2.0"]);
  expect(versionsInFeed(feed, true).slice(0, 3)).toEqual(["0.10.0", "0.10.0-dev.10", "0.10.0-dev.2"]);
});
