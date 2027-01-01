import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  CHECK_EVERY_MS, checkForAndroidUpdate, compareVersions, dismissUpdate, isCheckDue, isDismissed, knownUpdate, newestVersion, releasePage,
} from "../src/lib/androidUpdates";

const release = (tag: string, x = {}) => ({ tag_name: tag, draft: false, prerelease: tag.includes("-"), assets: [{ name: "glint-android.apk" }], ...x });

const real = { fetch: globalThis.fetch, storage: globalThis.localStorage };
const asked: [string, RequestInit][] = [];
let answer: () => Response = () => new Response("{}");
beforeEach(() => {
  const saved = new Map<string, string>();
  globalThis.localStorage = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) } as unknown as Storage;
  asked.length = 0;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    asked.push([url, init]);
    return answer();
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = real.fetch;
  globalThis.localStorage = real.storage;
});

test("versions sort like semver says, test versions first", () => {
  const sorted = ["0.3.1", "0.4.0-alpha.beta", "0.4.0-dev", "0.4.0-dev.2", "0.4.0-dev.10", "0.4.0-dev.x", "0.4.0", "0.4.1-dev.1", "0.10.0", "1.0.0"];
  for (let i = 1; i < sorted.length; i++) {
    expect(compareVersions(sorted[i - 1], sorted[i])).toBeLessThan(0);
    expect(compareVersions(sorted[i], `v${sorted[i - 1]}`)).toBeGreaterThan(0);
  }
  expect(compareVersions("v0.4.0", "0.4.0")).toBe(0);
  expect(compareVersions("nightly", "0.4.0")).toBeNull();
});

test("only offers finished releases from the chosen channel that have an Android app", () => {
  const all = [
    release("v0.6.0", { assets: [{ name: "Glint_0.6.0_x64-setup.exe" }] }), release("v0.7.0", { draft: true }), release("nightly"),
    release("v0.4.0"), release("v0.5.0-dev.2"), release("v0.5.0-dev.10"), null,
  ];
  expect(newestVersion(all, "stable")).toBe("0.4.0");
  expect(newestVersion(all, "dev")).toBe("0.5.0-dev.10");
  // The address for stable versions answers with one release
  expect(newestVersion(release("v0.4.0"), "stable")).toBe("0.4.0");
  expect(newestVersion({ message: "Not Found" }, "stable")).toBeNull();
});

test("checks once a day for each channel, and remembers what it found", async () => {
  const now = 1_800_000_000_000;
  answer = () => Response.json(release("v0.4.0"));
  expect(isCheckDue("stable", now)).toBe(true);
  await checkForAndroidUpdate("stable", now);
  expect(isCheckDue("stable", now + CHECK_EVERY_MS - 1)).toBe(false);
  expect(isCheckDue("stable", now + CHECK_EVERY_MS)).toBe(true);
  expect(isCheckDue("stable", now - 1000)).toBe(true);
  expect(isCheckDue("dev", now)).toBe(true);
  expect(knownUpdate("stable", "0.3.1")).toBe("0.4.0");
  expect(knownUpdate("stable", "0.4.0-dev.3")).toBe("0.4.0");
  expect(knownUpdate("stable", "0.4.0")).toBeNull();
  expect(knownUpdate("stable", "0.5.0-dev.1")).toBeNull();
  expect(knownUpdate("dev", "0.3.1")).toBeNull();
});

test("says nothing about the person", async () => {
  answer = () => Response.json([]);
  await checkForAndroidUpdate("dev");
  const [url, init] = asked[0];
  expect(url).toBe("https://api.github.com/repos/RealEzra/Glint/releases?per_page=10");
  expect(init).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });
  expect(init.headers).toBeUndefined();
  expect(init.body).toBeUndefined();
});

test("offline tries again later, and an error from GitHub waits a day but keeps the last answer", async () => {
  const now = 1_800_000_000_000;
  answer = () => { throw new TypeError("Failed to fetch"); };
  await expect(checkForAndroidUpdate("stable", now)).rejects.toThrow();
  expect(isCheckDue("stable", now)).toBe(true);
  answer = () => Response.json(release("v0.4.0"));
  await checkForAndroidUpdate("stable", now);
  answer = () => new Response("", { status: 403 });
  await expect(checkForAndroidUpdate("stable", now + CHECK_EVERY_MS)).rejects.toThrow();
  expect(isCheckDue("stable", now + CHECK_EVERY_MS + 1)).toBe(false);
  expect(knownUpdate("stable", "0.3.1")).toBe("0.4.0");
});

test("dismissing covers one version only", () => {
  dismissUpdate("0.4.0");
  expect(isDismissed("0.4.0")).toBe(true);
  expect(isDismissed("0.4.1")).toBe(false);
  expect(releasePage("0.4.0-dev.3")).toBe("https://github.com/RealEzra/Glint/releases/tag/v0.4.0-dev.3");
});
