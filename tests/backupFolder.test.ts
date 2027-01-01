/** Copies of the weekly backups in a folder of the person's choice, with a stand-in for the app. */
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { fakeApp } from "./fakeApp";

const FOLDER = "D:\\Sync\\Glint";
let asked: string[] = [];
let picked: string | null = FOLDER;
let state = { folder: null as string | null, copiedAt: null as number | null, problem: null as string | null };
let own: { name: string; createdAt: number; plays: number }[] = [];
let gone = false;

async function rust(command: string, args: { createdAt: number; plays: number }) {
  asked.push(command);
  switch (command) {
    case "load_playlists": return { favorites: [], playlists: [] };
    case "list_backups": return own;
    case "finish_backup": own = [{ name: "new", ...args }, ...own]; return;
    case "get_backup_folder": return state;
    case "leave_backup_folder": return (state = { folder: null, copiedAt: null, problem: null });
    case "pick_backup_folder":
      if (picked === null) return null;
      if (gone) throw "Glint can't find this folder right now.";
      return (state = { folder: picked, copiedAt: own[0]?.createdAt ?? null, problem: null });
    case "copy_backup_to_folder":
      if (state.folder) state = gone ? { ...state, problem: "Glint can't find this folder right now." } : { ...state, copiedAt: own[0]?.createdAt ?? null, problem: null };
      return state;
  }
}

/** A listening history with nothing in it. */
function request<T>(result: T) {
  const req = { result, onsuccess: null as (() => void) | null };
  setTimeout(() => req.onsuccess?.());
  return req;
}
const database = {
  transaction: () => {
    const tx = { oncomplete: null as (() => void) | null, objectStore: () => ({ getAll: () => request([]), getAllKeys: () => request([]) }) };
    setTimeout(() => tx.oncomplete?.());
    return tx;
  },
};

let putBack: () => void;
let folder: typeof import("../src/lib/backup/backupFolder");
let extras: typeof import("../src/store/extrasStore").useExtrasStore;
beforeAll(async () => {
  putBack = fakeApp(rust as never, { indexedDB: { open: () => request(database) }, IDBKeyRange: { lowerBound: (key: unknown) => key } });
  folder = await import("../src/lib/backup/backupFolder");
  extras = (await import("../src/store/extrasStore")).useExtrasStore;
});
afterAll(() => putBack());
beforeEach(() => {
  [asked, own, picked, gone] = [[], [{ name: "a", createdAt: 5, plays: 1 }], FOLDER, false];
  state = { folder: null, copiedAt: null, problem: null };
  folder.useBackupFolder.setState({ state: null, busy: false, error: null, left: null });
});
const now = () => folder.useBackupFolder.getState();

test("picking a folder uses the backup there is, and closing the window changes nothing", async () => {
  picked = null;
  await now().pick();
  expect([now().state, now().busy, asked]).toEqual([null, false, ["pick_backup_folder"]]);
  picked = FOLDER;
  await now().pick();
  expect(now().state).toEqual({ folder: FOLDER, copiedAt: 5, problem: null });
  expect(asked).not.toContain("write_backup");
});

test("without a backup yet, it makes one so there's a first copy right away", async () => {
  own = [];
  extras.setState({ trackNotes: { a: { note: "Hello", bookmarks: [] } } });
  await now().pick();
  extras.setState({ trackNotes: {} });
  expect(asked.slice(-3)).toEqual(["write_backup", "finish_backup", "copy_backup_to_folder"]);
  expect(now().state?.copiedAt).toBe(own[0].createdAt);
});

test("says what's wrong, and nothing more once it works again", async () => {
  await now().pick();
  gone = true;
  await now().copy();
  expect([now().state?.problem, now().error]).toEqual(["Glint can't find this folder right now.", null]);
  // Another one that doesn't work either: the first stays
  await now().pick();
  expect([now().state?.folder, now().error]).toEqual([FOLDER, "Glint can't find this folder right now."]);
  gone = false;
  await now().copy();
  expect([now().state?.problem, now().error]).toEqual([null, null]);
});

test("turning it off says where the files still are, and so does clearing the history", async () => {
  await now().pick();
  expect(folder.historyLeftIn(now().state?.folder)).toContain(`not the copies in ${FOLDER}`);
  await now().turnOff();
  expect([now().state?.folder, now().left]).toEqual([null, FOLDER]);
  expect(folder.historyLeftIn(now().state?.folder)).toContain("somewhere else");
  // Picked again
  await now().pick();
  expect(now().left).toBeNull();
});

test("the web player and the widget never ask for it", async () => {
  const w = window as unknown as Record<string, { metadata: { currentWindow: { label: string } } }>;
  const app = w.__TAURI_INTERNALS__;
  const { currentWindow } = app.metadata;
  const all = async () => {
    await now().load();
    await now().copy();
    await now().pick();
    await now().turnOff();
  };
  app.metadata.currentWindow = { ...currentWindow, label: "mini" };
  await all();
  app.metadata.currentWindow = currentWindow;
  delete w.__TAURI_INTERNALS__;
  await all();
  w.__TAURI_INTERNALS__ = app;
  expect(asked).toEqual([]);
});
