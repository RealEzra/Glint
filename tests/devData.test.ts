import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const script = readFileSync(new URL("../public/dev-data.js", import.meta.url), "utf8");

class FakeStorage {
  #kept = new Map<string, string>();
  get length() {
    return this.#kept.size;
  }
  getItem(name: string) {
    return this.#kept.get(String(name)) ?? null;
  }
  setItem(name: string, value: string) {
    this.#kept.set(String(name), String(value));
  }
  removeItem(name: string) {
    this.#kept.delete(String(name));
  }
  key(i: number) {
    return [...this.#kept.keys()][i] ?? null;
  }
  clear() {
    this.#kept.clear();
  }
  /** What's really there. */
  all() {
    return Object.fromEntries(this.#kept);
  }
}

/** Each test needs a storage class of its own, because the script changes it. */
function page(saved: Record<string, string>, dev: object, label = "main") {
  const Own = (() => {
    const copy = class extends FakeStorage {};
    for (const [name, what] of Object.entries(Object.getOwnPropertyDescriptors(FakeStorage.prototype))) {
      if (name !== "constructor") Object.defineProperty(copy.prototype, name, what);
    }
    return copy;
  })();
  const localStorage = new Own();
  const sessionStorage = new Own();
  for (const [name, value] of Object.entries(saved)) localStorage.setItem(name, value);
  const opened: string[] = [];
  class Factory {
    open(name: string) {
      opened.push(name);
    }
    deleteDatabase(name: string) {
      opened.push(`-${name}`);
    }
  }
  const heard: ((e: Event) => void)[] = [];
  const state = { stopped: false, reloaded: false };
  const window = {
    localStorage,
    sessionStorage,
    indexedDB: "reset" in dev ? undefined : new Factory(),
    DOMException,
    console,
    StorageEvent: class {
      constructor(readonly type: string, what: object) {
        Object.assign(this, what);
      }
    },
    addEventListener: (_: string, listener: (e: Event) => void) => heard.push(listener),
    dispatchEvent: (e: Event) => heard.forEach((listener) => listener(e)),
    stop: () => (state.stopped = true),
    location: { reload: () => (state.reloaded = true) },
    __TAURI_INTERNALS__: { metadata: { currentWindow: { label } } },
    __GLINT_DEV__: { enabled: true, testData: true, ...dev },
    __GLINT_DEV_READY__: undefined as Promise<void> | undefined,
  };
  new Function("window", script)(window);
  return { window, localStorage, sessionStorage, opened, heard, state };
}

const REAL = { glint_companion_prefs_v1: '{"discordStatus":true,"theme":"dark"}', glint_listenbrainz_account: "secret", glint_found_v1: "[]" };

describe("test data in the browser", () => {
  test("has its own names, and the real ones can't be read, changed or removed", () => {
    const { localStorage } = page(REAL, {});
    expect(localStorage.getItem("glint_found_v1")).toBeNull();
    expect(localStorage.length).toBe(0);
    localStorage.setItem("glint_found_v1", "changed");
    localStorage.setItem("glint_new", "1");
    expect(localStorage.getItem("glint_found_v1")).toBe("changed");
    expect([localStorage.length, localStorage.key(0), localStorage.key(2)]).toEqual([2, "glint_found_v1", null]);
    localStorage.removeItem("glint_companion_prefs_v1");
    localStorage.clear();
    expect(localStorage.length).toBe(0);
    expect(localStorage.all()).toEqual(REAL);
  });

  test("leaves sessionStorage as it is", () => {
    const { sessionStorage } = page(REAL, {});
    sessionStorage.setItem("glint_jam_place", "x");
    expect(sessionStorage.all()).toEqual({ glint_jam_place: "x" });
  });

  test("gives databases their own names", () => {
    const { window, opened } = page({}, {});
    window.indexedDB!.open("glint_history");
    window.indexedDB!.deleteDatabase("glint_words");
    expect(opened).toEqual(["test-data:glint_history", "-test-data:glint_words"]);
  });

  test("only hears about its own changes from other windows", () => {
    const { window, heard, localStorage } = page(REAL, {});
    const seen: unknown[] = [];
    heard.push((e) => seen.push((e as StorageEvent).key));
    const tell = (key: string) => {
      let stopped = false;
      const e = { type: "storage", key, storageArea: localStorage, stopImmediatePropagation: () => (stopped = true) } as unknown as Event;
      for (const listener of [...heard]) if (!stopped) listener(e);
    };
    tell("glint_found_v1");
    expect(seen).toEqual([]);
    tell("test-data:glint_found_v1");
    expect(seen).toEqual(["glint_found_v1"]);
    expect(window.__GLINT_DEV_READY__).toBeUndefined();
  });

  test("can't use up the room of the real data", () => {
    const { localStorage } = page(REAL, {});
    localStorage.setItem("glint_big", "x".repeat(1_000_000));
    expect(() => localStorage.setItem("glint_more", "x".repeat(600_000))).toThrow("full");
    // Saving the same thing again isn't more
    localStorage.setItem("glint_big", "y".repeat(1_200_000));
    expect(localStorage.all()).toMatchObject(REAL);
  });

  test("begins as a copy without accounts, once", async () => {
    const reset = { from: "copy", id: 5 };
    const first = page(REAL, { reset });
    await first.window.__GLINT_DEV_READY__;
    expect(first.state).toEqual({ stopped: true, reloaded: true });
    const all = first.localStorage.all();
    expect(all).toMatchObject(REAL);
    expect(JSON.parse(all["test-data:glint_companion_prefs_v1"])).toEqual({ discordStatus: false, theme: "dark" });
    expect(all["test-data:glint_found_v1"]).toBe("[]");
    expect("test-data:glint_listenbrainz_account" in all).toBe(false);

    const second = page({ ...all, "test-data:glint_found_v1": "kept" }, { reset });
    expect(second.state.stopped).toBe(false);
    expect(second.localStorage.getItem("glint_found_v1")).toBe("kept");
  });

  test("begins empty", async () => {
    const { window, localStorage } = page({ ...REAL, "test-data:glint_old": "1" }, { reset: { from: "library", id: 6 } });
    await window.__GLINT_DEV_READY__;
    expect(localStorage.all()).toEqual({ ...REAL, "test-data:#began": "6" });
  });

  test("other windows leave the beginning to the main one", () => {
    expect(page(REAL, { reset: { from: "copy", id: 5 } }, "mini").state.stopped).toBe(false);
  });
});

describe("index.html", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const inline = html.match(/<script>([\s\S]*?)<\/script>/)![1].replace("<\\/script>", "</script>");
  const run = (window: Record<string, unknown>, saved: string | null = null) => {
    const written: string[] = [];
    new Function("window", "document", "localStorage", inline)(window, { write: (text: string) => written.push(text) }, { getItem: () => saved });
    return { written, dev: window.__GLINT_DEV__ };
  };

  test("loads nothing for the dev tools unless they're on", () => {
    expect(run({})).toEqual({ written: [], dev: undefined });
    expect(run({ __TAURI_INTERNALS__: {} }, '{"enabled":true,"testData":true}')).toEqual({ written: [], dev: undefined });
    expect(run({ __GLINT_DEV__: { enabled: false, testData: true } })).toEqual({ written: [], dev: undefined });
    expect(run({ __GLINT_ANDROID__: { getDevJson: () => "broken" } }).written).toEqual([]);
  });

  test("loads the test data before anything reads the real one", () => {
    expect(run({ __GLINT_DEV__: { enabled: true, testData: true } }).written[0]).toContain("dev-data.js");
    expect(run({ __GLINT_ANDROID__: { getDevJson: () => '{"enabled":true,"testData":true}' } }).written).toHaveLength(1);
    expect(html.indexOf("dev-data.js")).toBeLessThan(html.indexOf('read("glint_companion_prefs_v1")'));
  });
});
