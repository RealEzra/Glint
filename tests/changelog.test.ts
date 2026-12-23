import { expect, test } from "bun:test";
import { version } from "../package.json";
import { parseChangelog, releaseMarkdown, releasesFor, whatsNew } from "../src/lib/changelog";

const sample = parseChangelog(`# Changelog
Intro that isn't part of a version.

## Unreleased
### New
- **Thing:** soon

## 0.4.0 - 2027-01-10
### New
- Four
### Fixed
- Bug

## 0.3.1 - 2026-12-23
Just text.

## 0.3.0 - 2026-12-20
- Old
`);
const versions = (last: string | null, current: string) => whatsNew(sample, last, current).map((r) => r.version);

test("reads versions, dates and groups", () => {
  expect(sample.map((r) => r.version)).toEqual([null, "0.4.0", "0.3.1", "0.3.0"]);
  expect(sample[1]).toEqual({ version: "0.4.0", date: "2027-01-10", groups: [{ title: "New", items: ["Four"] }, { title: "Fixed", items: ["Bug"] }] });
  expect(sample[2].groups).toEqual([{ title: "", items: ["Just text."] }]);
  expect(releaseMarkdown(sample[1])).toBe("### New\n- Four\n\n### Fixed\n- Bug");
});

test("shows every version since the last one, once", () => {
  expect(versions("0.3.0", "0.4.0")).toEqual(["0.4.0", "0.3.1"]);
  expect(versions("0.3.1", "0.4.0")).toEqual(["0.4.0"]);
  expect(versions("0.4.0", "0.4.0")).toEqual([]);
});

test("stays quiet for new installs and older versions", () => {
  expect(versions(null, "0.4.0")).toEqual([]);
  expect(versions("0.4.0", "0.3.1")).toEqual([]);
  expect(versions("unknown", "0.4.0")).toEqual(["0.4.0"]);
});

test("unreleased changes belong to test versions and forgotten headings only", () => {
  expect(releasesFor(sample, "0.4.0").map((r) => r.version)).toEqual(["0.4.0", "0.3.1", "0.3.0"]);
  expect(versions("0.4.0", "0.5.0-dev.1")).toEqual(["0.5.0-dev.1"]);
  expect(versions("0.5.0-dev.1", "0.5.0-dev.2")).toEqual([]);
  expect(versions("0.5.0-dev.2", "0.5.0")).toEqual(["0.5.0"]);
  expect(versions("0.4.0", "0.10.0")).toEqual(["0.10.0"]);
});

test("the real changelog covers this version, newest first", async () => {
  const text = await Bun.file(new URL("../CHANGELOG.md", import.meta.url)).text();
  const all = parseChangelog(text);
  // Every heading was understood
  expect(all.length).toBe(text.match(/^## /gm)!.length);
  expect(releasesFor(all, version).length).toBeGreaterThan(0);
  const dates = all.flatMap((r) => r.date ?? []);
  expect(dates).toEqual([...dates].sort().reverse());
  for (const { groups } of all) for (const g of groups) expect(["", "New", "Improved", "Fixed"]).toContain(g.title);
});
