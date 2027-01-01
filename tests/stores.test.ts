/** The stores that keep what people made: what they save, what damaged data does to them, and a full disk. */
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import type { LocalTrack } from "../src/lib/local/types";
import { forgetModules } from "./freshModules";

const NAMES = ["window", "document", "localStorage", "fetch"] as const;
const before = new Map(NAMES.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));

const saved = new Map<string, string>();
let full = false;
const storage = {
  getItem: (key: string) => saved.get(key) ?? null,
  setItem: (key: string, value: string) => {
    if (full) throw Object.assign(new Error("full"), { name: "QuotaExceededError" });
    saved.set(key, value);
  },
  removeItem: (key: string) => void saved.delete(key),
};
/** An element that takes anything. */
const page = { classList: { toggle: () => {}, add: () => {}, remove: () => {} }, style: { setProperty: () => {}, removeProperty: () => {}, getPropertyValue: () => "" }, dataset: {}, setAttribute: () => {}, removeAttribute: () => {} };

const load = async () => ({
  app: (await import("../src/store/appStore")).useAppStore,
  looks: (await import("../src/store/lookStore")).useLookStore,
  messages: (await import("../src/store/messageStore")).useMessageStore,
  moments: (await import("../src/store/momentsStore")).useMomentsStore,
  remixes: (await import("../src/store/remixStore")).useRemixStore,
  lyrics: (await import("../src/store/songLyricsStore")).useSongLyricsStore,
  effects: (await import("../src/store/effectsStore")).useEffectsStore,
  player: (await import("../src/store/playerStore")).usePlayerStore,
  scrobble: (await import("../src/store/scrobbleStore")).useScrobbleStore,
});
let stores: Awaited<ReturnType<typeof load>>;
/** Like closing and opening Glint. */
const restart = async () => {
  forgetModules();
  stores = await load();
};

beforeAll(async () => {
  const media = () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} });
  const fakes: Record<(typeof NAMES)[number], unknown> = {
    window: Object.assign(new EventTarget(), { matchMedia: media, setTimeout, clearTimeout, setInterval, clearInterval, location: { search: "", hash: "", pathname: "/", hostname: "localhost" } }),
    document: Object.assign(new EventTarget(), { hidden: false, documentElement: page, body: page, querySelector: () => null }),
    localStorage: storage,
    fetch: async () => Response.json({ valid: true, user_name: "ada" }),
  };
  for (const name of NAMES) Object.defineProperty(globalThis, name, { value: fakes[name], configurable: true, writable: true });
  await restart();
});
beforeEach(() => void (full = false));
afterAll(() => {
  for (const [name, old] of before) {
    if (old) Object.defineProperty(globalThis, name, old);
    else delete (globalThis as Record<string, unknown>)[name];
  }
  forgetModules();
});

const song: LocalTrack = { path: "/a.flac", title: "A", artist: "Ada", album: "One", durationMs: 200_000 };
const part = { startMs: 1000, lengthMs: 20_000, note: "here" };

test("moments last until the next start, and removing one can be undone", async () => {
  stores.moments.getState().add(song, part);
  stores.moments.getState().add({ ...song, path: "/b.flac", title: "B" }, part);
  await restart();
  const { moments, change, remove } = stores.moments.getState();
  expect(moments.map((m) => m.title).sort()).toEqual(["A", "B"]);
  const a = moments.find((m) => m.title === "A")!;
  change(a.id, { ...part, note: "changed" });
  const undo = remove(a.id);
  expect(stores.moments.getState().moments.map((m) => m.title)).toEqual(["B"]);
  undo();
  expect(stores.moments.getState().moments.find((m) => m.id === a.id)?.note).toBe("changed");
});

test("a full disk says so, and shows nothing that isn't saved", () => {
  const { moments, add } = stores.moments.getState();
  const songs = stores.lyrics.getState().songs;
  full = true;
  expect(() => add(song, part)).toThrow("no room left");
  expect(stores.moments.getState().moments).toBe(moments);
  expect(() => stores.lyrics.getState().setOffset(song, 500)).toThrow("no room left");
  expect(stores.lyrics.getState().songs).toBe(songs);
  const take = { fromMs: 0, toMs: 1000, moves: [{ at: 0, kind: "pad", pad: 1, on: true }] } as never;
  expect(() => stores.remixes.getState().add(song, take)).toThrow("no room left");
  expect(stores.remixes.getState().remixes).toEqual([]);
});

test("damaged data doesn't keep Glint from starting", async () => {
  const good = saved.get("glint_moments_v1")!;
  for (const broken of ["{", "null", "3", '"x"', "[null,1,{}]", '{"a":1}']) {
    for (const key of [...saved.keys(), "glint_companion_prefs_v1", "glint_moments_v1", "glint_remixes_v1", "glint_song_lyrics_v1", "glint_listenbrainz_account"]) saved.set(key, broken);
    await restart();
    expect(stores.moments.getState().moments).toEqual([]);
    expect(stores.remixes.getState().remixes).toEqual([]);
    expect(typeof stores.lyrics.getState().songs).toBe("object");
    expect(stores.app.getState().uiStyle).toBe("material");
    expect(stores.scrobble.getState().account).toBeNull();
  }
  saved.clear();
  saved.set("glint_moments_v1", good);
  await restart();
  expect(stores.moments.getState().moments).toHaveLength(2);
});

test("settings from a backup are checked one by one, and private ones stay", () => {
  const { app } = stores;
  const usual = app.getState().currentPrefs();
  app.setState({ soloistApiKey: "mine" });
  const odd: unknown[] = [null, 5, "x", [], {}, NaN, -1, true];
  for (const value of odd) {
    app.getState().restorePrefs(Object.fromEntries([...Object.keys(usual), "nonsense", "__proto__"].map((key) => [key, value])));
    const now = app.getState().currentPrefs() as unknown as Record<string, unknown>;
    expect("nonsense" in now).toBe(false);
    for (const [key, was] of Object.entries(usual)) expect([key, Array.isArray(now[key]), typeof now[key]]).toEqual([key, Array.isArray(was), typeof was]);
    expect(now.soloistApiKey).toBe("mine");
  }
  app.getState().restorePrefs({ uiStyle: "swiss", crossfade: 6 });
  expect([app.getState().uiStyle, app.getState().crossfade]).toEqual(["swiss", 6]);
  full = true;
  expect(() => app.getState().restorePrefs({ uiStyle: "fluent" })).toThrow("no room left");
});

test("every setting has a value that's kept over a restart", async () => {
  const { app } = stores;
  app.getState().setSeekShape(true);
  app.getState().setSurprises(false);
  app.getState().setCrossfade(4);
  const was = app.getState().currentPrefs();
  expect(Object.values(was)).not.toContain(undefined);
  await restart();
  expect(stores.app.getState().currentPrefs()).toEqual(was);
});

test("trying a look changes nothing for good until it's used", () => {
  const { app, looks, messages } = stores;
  app.getState().setUiStyle("glass");
  const look = { id: "x", name: "Night", settings: { uiStyle: "swiss", theme: "dark" } } as never;
  looks.getState().tryLook(look);
  expect([app.getState().uiStyle, app.getState().ambientOpen]).toEqual(["swiss", true]);
  expect(JSON.parse(saved.get("glint_companion_prefs_v1")!).uiStyle).toBe("glass");
  looks.getState().goBack();
  expect([app.getState().uiStyle, app.getState().ambientOpen, looks.getState().trying]).toEqual(["glass", false, null]);
  looks.getState().use(look, true);
  expect([app.getState().uiStyle, app.getState().looks.map((l) => l.name)]).toEqual(["swiss", ["Night"]]);
  const undo = messages.getState().message?.undo;
  undo?.();
  expect(app.getState().uiStyle).toBe("glass");
});

test("the newest held effect is heard, and letting go brings back the one before", () => {
  const { effects } = stores;
  const heard: unknown[] = [];
  stores.player.setState({ holdEffect: (effect: unknown) => void heard.push(effect), setEffects: () => {} } as never);
  const { press, release, releaseAll } = effects.getState();
  press("echo" as never);
  press("stutter" as never);
  press("stutter" as never);
  release("stutter" as never);
  release("echo" as never);
  press("echo" as never);
  releaseAll();
  expect(heard).toEqual(["echo", "stutter", "echo", null, "echo", null]);
});

test("a ListenBrainz token is checked before it's kept, and leaves with its account", async () => {
  const { connect, disconnect } = stores.scrobble.getState();
  for (const token of ["", "two words", "ключ"]) await expect(connect(token)).rejects.toThrow("isn't a ListenBrainz token");
  await connect("  abc-123 ");
  expect(stores.scrobble.getState().account).toEqual({ token: "abc-123", name: "ada", on: true });
  // It must never be part of a backup
  expect(JSON.stringify(stores.app.getState().currentPrefs())).not.toContain("abc-123");
  disconnect();
  expect([stores.scrobble.getState().account, saved.has("glint_listenbrainz_account")]).toEqual([null, false]);
});
