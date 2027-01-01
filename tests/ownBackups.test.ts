/** Glint's own weekly backups, with its real stores. The database and the files are stand-ins. */
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import type { ListeningRecord } from "../src/lib/history/types";
import { forgetModules } from "./freshModules";

type Entries = Map<IDBValidKey, unknown>;
const stores: Record<string, Entries> = { plays: new Map(), covers: new Map() };
/** How many entries were read at once. */
let largest = 0;

function request<T>(result: T) {
  const req = { result, onsuccess: null as (() => void) | null };
  setTimeout(() => req.onsuccess?.());
  return req;
}
const read = (name: string, above: number | string | null, most: number) => {
  const found = [...stores[name]].sort(([a], [b]) => (a < b ? -1 : 1)).filter(([key]) => above === null || key > above).slice(0, most);
  largest = Math.max(largest, found.length);
  return found;
};
const database = {
  transaction: () => {
    const tx = {
      oncomplete: null as (() => void) | null,
      objectStore: (name: string) => ({
        getAll: (above: string | null, most: number) => request(read(name, above, most).map(([, value]) => value)),
        getAllKeys: (above: string | null, most: number) => request(read(name, above, most).map(([key]) => key)),
        put: (value: { playedAt?: number }, key?: string) => void stores[name].set(key ?? value.playedAt!, value),
        clear: () => stores[name].clear(),
      }),
    };
    setTimeout(() => tx.oncomplete?.());
    return tx;
  },
};

let files: { name: string; createdAt: number; plays: number; text: string }[] = [];
let unfinished = "";
let asked: string[] = [];
let largestPart = 0;
async function rust(command: string, args: { part: string; first: boolean; createdAt: number; plays: number; name: string; from: number }) {
  asked.push(command);
  switch (command) {
    case "load_playlists": return { favorites: [], playlists: [] };
    case "list_backups": return files.map(({ text: _, ...file }) => file);
    case "write_backup":
      largestPart = Math.max(largestPart, args.part.length);
      unfinished = args.first ? args.part : unfinished + args.part;
      return;
    case "finish_backup":
      files = [{ name: `glint-backup-${args.createdAt}-${args.plays}.json`, createdAt: args.createdAt, plays: args.plays, text: unfinished }, ...files].slice(0, 3);
      return;
    case "read_backup": {
      const { text } = files.find((f) => f.name === args.name)!;
      const next = args.from + 50_000;
      return { text: text.slice(args.from, next), next: next < text.length ? next : null };
    }
    case "delete_backups":
      files = [];
  }
}

const saved = new Map<string, string>();
/** What there's no room for. */
let full: string | null = null;
const fakes: Record<string, unknown> = {
  indexedDB: { open: () => request(database) },
  IDBKeyRange: { lowerBound: (key: unknown) => key },
  localStorage: {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (k === full || full === "all") throw new DOMException("Setting the value exceeded the quota.", "QuotaExceededError");
      saved.set(k, v);
    },
    removeItem: (k: string) => saved.delete(k),
  },
};
const real = new Map<string, PropertyDescriptor | undefined>();
let own: typeof import("../src/lib/backup/ownBackups");
let extras: typeof import("../src/store/extrasStore").useExtrasStore;
let fakeWindow: Record<string, unknown>;

beforeAll(async () => {
  forgetModules();
  fakeWindow = Object.assign(new EventTarget(), {
    setTimeout, clearTimeout, setInterval, clearInterval,
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    location: { search: "", hash: "", pathname: "/", hostname: "localhost", href: "http://localhost/" },
    __TAURI_INTERNALS__: { invoke: rust, transformCallback: () => 0, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } } },
  }) as unknown as Record<string, unknown>;
  const root = { classList: { toggle: () => {}, add: () => {}, remove: () => {} }, dataset: {}, style: { setProperty: () => {}, removeProperty: () => {}, getPropertyValue: () => "" } };
  for (const [key, value] of Object.entries({ ...fakes, window: fakeWindow, document: Object.assign(new EventTarget(), { hidden: false, documentElement: root }) })) {
    real.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  own = await import("../src/lib/backup/ownBackups");
  extras = (await import("../src/store/extrasStore")).useExtrasStore;
});
afterAll(() => {
  forgetModules();
  for (const [key, old] of real) {
    if (old) Object.defineProperty(globalThis, key, old);
    else delete (globalThis as Record<string, unknown>)[key];
  }
});
beforeEach(() => {
  for (const store of Object.values(stores)) store.clear();
  files = [];
  asked = [];
  largest = largestPart = 0;
  saved.clear();
  full = null;
});

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 31);
const at = (daysAgo: number, plays: number) => ({ name: `${daysAgo}`, createdAt: NOW - daysAgo * DAY, plays });

test("one a week, and none while the history is lost", () => {
  const plan = (files: ReturnType<typeof at>[], plays: number, declined?: number) => own.planBackup(files, plays, NOW, declined);
  expect(plan([], 0)).toBe("write");
  expect(plan([at(6, 100)], 104)).toBe("wait");
  expect(plan([at(7, 100), at(14, 90)], 104)).toBe("write");
  // Empty, or nearly
  expect(plan([at(1, 100), at(8, 90)], 0)).toEqual({ lost: [at(1, 100), at(8, 90)] });
  expect(plan([at(14, 90), at(7, 100)], 12)).toEqual({ lost: [at(7, 100), at(14, 90)] });
  // Not wanted back, also once there's a newer one with less in it
  expect(plan([at(8, 100), at(15, 90)], 12, at(8, 100).createdAt)).toBe("write");
  expect(plan([at(1, 12), at(8, 100)], 14, at(8, 100).createdAt)).toBe("wait");
  // Made while the clock was wrong
  expect(plan([at(-400, 100)], 104)).toBe("write");
});

const play = (n: number): ListeningRecord => ({ trackId: `song ${n % 900}`, name: `Lied „${n % 900}“`, artist: "Ä", durationMs: 200_000, listenedMs: 190_000, playedAt: 1_600_000_000_000 + n });
function fill(count: number) {
  for (let n = 0; n < count; n++) stores.plays.set(play(n).playedAt, play(n));
  for (let n = 0; n < Math.min(count, 900); n++) stores.covers.set(`song ${n}`, `data:image/jpeg;base64,${n}`);
}

test("a long history is saved in small parts and comes back whole", async () => {
  fill(5000);
  expect(await own.lookAfterBackups(5000)).toBeNull();
  expect(files.map((f) => f.plays)).toEqual([5000]);
  expect([largest, largestPart < 700_000]).toEqual([1000, true]);
  // The next look finds a fresh one
  await own.lookAfterBackups(5001);
  expect(files).toHaveLength(1);

  // The browser's storage is gone
  for (const store of Object.values(stores)) store.clear();
  asked = [];
  const backup = await own.lookAfterBackups(0);
  expect(backup?.plays).toHaveLength(5000);
  expect(backup?.plays[901]).toEqual({ ...play(901), albumArt: "data:image/jpeg;base64,1" });
  expect(asked).not.toContain("write_backup");
  expect(files.map((f) => f.plays)).toEqual([5000]);
});

test("a damaged one is passed over", async () => {
  files = [{ ...at(1, 10), text: "{" }, { ...at(8, 9), text: JSON.stringify({ app: "glint", format: 1, plays: [play(1)] }) }];
  expect((await own.lookAfterBackups(0))?.plays).toHaveLength(1);
  files.pop();
  expect(await own.lookAfterBackups(0)).toBeNull();
  expect(files).toHaveLength(1);
});

test("any of them can be opened, while the history is fine", async () => {
  files = [{ ...at(1, 1), text: JSON.stringify({ app: "glint", format: 1, createdAt: 5, plays: [play(1)] }) }, { ...at(8, 10), text: "{" }];
  expect((await own.listOwnBackups()).map((f) => f.plays)).toEqual([1, 10]);
  expect(await own.readOwnBackup("1")).toMatchObject({ createdAt: 5, plays: [play(1)] });
  await expect(own.readOwnBackup("8")).rejects.toThrow("This file is damaged");
  expect(asked).not.toContain("write_backup");
});

test("a new Glint with nothing in it makes none", async () => {
  await own.lookAfterBackups(0);
  expect(asked).toContain("list_backups");
  expect(files).toEqual([]);
});

test("clearing the history takes it out of the backups too, and what else there is stays", async () => {
  fill(20);
  extras.setState({ trackNotes: { a: { note: "Hello", bookmarks: [] } } });
  await own.lookAfterBackups(20);
  await extras.getState().clearStats();
  await own.startBackupsOver();
  expect(files.map((f) => [f.plays, f.text.includes("Hello"), f.text.includes("Lied")])).toEqual([[0, true, false]]);
  extras.setState({ trackNotes: {} });
});

test("a restore that can't save everything says so", async () => {
  const { restoreBackup } = await import("../src/lib/backup/backupFile");
  const { useAppStore } = await import("../src/store/appStore");
  const { useMessageStore } = await import("../src/store/messageStore");
  const backup = {
    createdAt: 1, settings: { theme: "light" }, notes: { a: { note: "Hello", bookmarks: [] } }, songLyrics: {}, pinned: [], plays: [play(1)],
    playlists: { favorites: [], playlists: [] },
  };
  full = "glint_companion_prefs_v1";
  await expect(restoreBackup(backup, true)).rejects.toThrow("There's no room left to save settings.");
  full = "glint_companion_notes_v1";
  await expect(restoreBackup(backup, false)).rejects.toThrow("There's no room left to save notes");
  full = null;
  await restoreBackup(backup, true);
  expect([JSON.parse(saved.get("glint_companion_prefs_v1")!).theme, saved.get("glint_companion_notes_v1")]).toEqual(["light", expect.stringContaining("Hello")]);

  // The first part of this test was the first time that something didn't fit
  expect(useMessageStore.getState().message).toMatchObject({ error: true, text: expect.stringContaining("no room left") });
  useMessageStore.getState().dismiss();
  full = "all";
  useAppStore.getState().setTheme("dark");
  extras.getState().saveTrackNote("a", "Again");
  expect([useAppStore.getState().theme, extras.getState().trackNotes.a.note]).toEqual(["dark", "Again"]);
  expect(useMessageStore.getState().message).toBeNull();
  extras.setState({ trackNotes: {}, listeningHistory: [] });
});

test("the web player never asks for a folder", async () => {
  const { __TAURI_INTERNALS__ } = fakeWindow;
  delete fakeWindow.__TAURI_INTERNALS__;
  fill(20);
  expect(await own.lookAfterBackups(0)).toBeNull();
  await own.startBackupsOver();
  fakeWindow.__TAURI_INTERNALS__ = __TAURI_INTERNALS__;
  expect(asked).toEqual([]);
});
