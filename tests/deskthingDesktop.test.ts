import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { pickPrefs, withPrefs } from "../deskthing-app/server/prefs";
import { DesktopPlayer, type DesktopState, noPlayback, type Playback } from "../deskthing-app/server/desktop";

const start = () => {
  const state: Playback = {
    statusText: "Connecting…", connectionLost: false, track: null, isPlaying: false, positionMs: 0, positionUpdatedAt: 0,
    volume: 80, canShuffle: true, shuffle: false, repeat: "off",
  };
  return { state, desktop: new DesktopPlayer(state) };
};
const playing = (x: Partial<DesktopState> = {}, media: DesktopState["media"] = {}): DesktopState => ({
  media: { active: true, sourceApp: "Local Files", title: "Song", artist: "Someone", album: "", isPlaying: true, positionMs: 10_000, durationMs: 60_000, ...media },
  ...x,
});

test("the Car Thing changes the volume, shuffle and repeat of Glint on the computer", () => {
  const { state, desktop } = start();
  desktop.read(playing({ volume: 35, shuffle: false, repeat: "context" }), 0, 0);
  expect(state).toMatchObject({ volume: 35, canShuffle: true, shuffle: false, repeat: "context" });

  expect(desktop.control("set_volume", { volume: 20 }, 1000)).toEqual([{ action: "set_volume", volume: 20 }]);
  expect(desktop.control("set_shuffle", { enabled: true }, 1000)).toEqual([{ action: "toggle_shuffle" }]);
  expect(desktop.control("set_shuffle", { enabled: true }, 1000)).toEqual([]);
  expect(desktop.control("set_repeat", { mode: "off" }, 1000)).toEqual([{ action: "cycle_repeat" }, { action: "cycle_repeat" }]);
  expect(desktop.control("set_repeat", { mode: "nonsense" }, 1000)).toEqual([]);
  // An answer from before the change doesn't bring the old values back, and later ones count again
  desktop.read(playing({ volume: 35, shuffle: false, repeat: "context" }), 900, 1100);
  expect(state).toMatchObject({ volume: 20, shuffle: true, repeat: "off" });
  desktop.read(playing({ volume: 50, shuffle: false, repeat: "off" }), 2500, 2600);
  expect(state).toMatchObject({ volume: 50, shuffle: false, repeat: "off" });
});

test("pause never starts the music, and play never stops it", () => {
  const { state, desktop } = start();
  desktop.read(playing({}, { isPlaying: false }), 0, 0);
  expect(desktop.control("pause", undefined, 100)).toEqual([]);
  expect(desktop.control("play", undefined, 100)).toEqual([{ action: "toggle_play" }]);
  // At once, and an answer from before it doesn't turn the button back
  expect(state.isPlaying).toBe(true);
  desktop.read(playing({}, { isPlaying: false }), 50, 400);
  expect(state).toMatchObject({ isPlaying: true, positionMs: 10_300 });
  expect(desktop.control("play", undefined, 500)).toEqual([]);

  expect(desktop.control("pause", undefined, 1400)).toEqual([{ action: "toggle_play" }]);
  expect(state).toMatchObject({ isPlaying: false, positionMs: 11_300 });
  desktop.read(playing(), 1300, 1500);
  expect(state).toMatchObject({ isPlaying: false, positionMs: 11_300 });
  // Later, what Glint says counts again
  desktop.read(playing({}, { positionMs: 12_000 }), 2600, 2600);
  expect(state).toMatchObject({ isPlaying: true, positionMs: 12_000 });
});

test("turning the dial doesn't hold up play and pause, and another song is always shown as it is", () => {
  const { state, desktop } = start();
  desktop.read(playing(), 0, 0);
  desktop.control("set_volume", { volume: 20 }, 1000);
  desktop.read(playing({}, { isPlaying: false }), 1100, 1100);
  expect(state.isPlaying).toBe(false);
  desktop.control("play", undefined, 1200);
  desktop.read(playing({}, { title: "Other", isPlaying: false, positionMs: 0 }), 1300, 1300);
  expect(state).toMatchObject({ isPlaying: false, positionMs: 0, track: { title: "Other" } });
  // With nothing on, Glint decides what to play
  desktop.read({ media: { active: false } }, 3000, 3000);
  expect(desktop.control("play", undefined, 3100)).toEqual([{ action: "toggle_play" }]);
  expect(state.isPlaying).toBe(false);
});

test("the Car Thing hides shuffle and repeat for players that don't have them", () => {
  const { state, desktop } = start();
  desktop.read(playing({ volume: 35 }), 0, 0);
  expect(state.canShuffle).toBe(false);
  expect(desktop.control("set_shuffle", { enabled: true }, 0)).toEqual([]);
  expect(desktop.control("set_repeat", { mode: "track" }, 0)).toEqual([]);
});

test("the Car Thing clears a stopped song and says when Glint is gone", () => {
  const { state, desktop } = start();
  desktop.read(playing(), 0, 0);
  expect(state).toMatchObject({ isPlaying: true, statusText: "Local Files", track: { title: "Song" } });
  desktop.read({ media: { active: false, title: "" } }, 900, 900);
  expect(state).toMatchObject({ isPlaying: false, track: null, connectionLost: false });

  desktop.read(playing(), 1800, 1800);
  desktop.missed();
  expect(state).toMatchObject({ connectionLost: false, isPlaying: true });
  expect(desktop.answers).toBe(true);
  desktop.missed();
  expect(state).toMatchObject({ connectionLost: true, isPlaying: false });
  expect(desktop.answers).toBe(false);
  desktop.read(playing(), 5000, 5000);
  expect(state).toMatchObject({ connectionLost: false, isPlaying: true });
});

test("with Soloist, the Car Thing only follows Glint for Glint's own songs, until Spotify goes on", () => {
  const { desktop } = start();
  const soloist = { ...noPlayback(), isPlaying: true };
  desktop.read(playing({}, { own: true }), 0, 0);
  expect(desktop.leads(null)).toBe(true);
  expect(desktop.leads(soloist)).toBe(true);
  desktop.read(playing({}, { own: true, isPlaying: false }), 900, 900);
  expect(desktop.leads(soloist)).toBe(false);
  expect(desktop.leads({ ...soloist, isPlaying: false })).toBe(true);

  // What Glint shows of other players, Soloist knows better
  desktop.read(playing(), 1800, 1800);
  expect(desktop.leads(soloist)).toBe(false);
  expect(desktop.leads(null)).toBe(true);
  desktop.read(playing({}, { own: true }), 2700, 2700);
  desktop.missed();
  desktop.missed();
  expect(desktop.leads(soloist)).toBe(false);
});

test("the Car Thing's song goes on between the positions Glint reports", () => {
  const { state, desktop } = start();
  desktop.read(playing(), 0, 0);
  desktop.read(playing(), 900, 900);
  desktop.read(playing(), 1800, 1800);
  expect(state.positionMs).toBe(11_800);
  desktop.read(playing({}, { positionMs: 30_000 }), 2700, 2700);
  expect(state.positionMs).toBe(30_000);
  desktop.read(playing({}, { positionMs: 30_000, isPlaying: false }), 3600, 3600);
  expect(state.positionMs).toBe(30_000);
});

test("looking for Soloist doesn't show on the Car Thing while Glint answers", () => {
  const code = readFileSync(new URL("../deskthing-app/server/index.ts", import.meta.url), "utf8");
  expect(code).not.toMatch(/statusText = /);
});

test("looks changed on the Car Thing are kept, and nothing else is", () => {
  const settings = {
    soloist_ws_url: { value: "ws://192.168.1.5:9090", label: "Soloist" },
    ui_style: { value: "material", label: "Theme", options: [] },
    show_on_screen_controls: { value: false, label: "Controls" },
  };
  const prefs = pickPrefs({
    uiStyle: "swiss", widgetLayout: "big-art", coverShape: "circle", pillSingleLyric: true, animateWidgetLyrics: true, idleIndicator: "eq",
    showOnScreenControls: true, animationPreset: "minimal", lowGpuMode: true, volume: 20,
  });
  expect(prefs).not.toHaveProperty("volume");
  expect(withPrefs(settings, prefs)).toEqual({
    soloist_ws_url: settings.soloist_ws_url,
    ui_style: { value: "swiss", label: "Theme", options: [] },
    show_on_screen_controls: { value: true, label: "Controls" },
  });
  expect(settings.ui_style.value).toBe("material");
});

test("every look is one of DeskThing's settings", () => {
  const code = readFileSync(new URL("../deskthing-app/server/index.ts", import.meta.url), "utf8");
  const prefs = readFileSync(new URL("../deskthing-app/server/prefs.ts", import.meta.url), "utf8");
  const ids = [...prefs.matchAll(/: "(\w+)",/g)].map((m) => m[1]);
  expect(ids).toHaveLength(9);
  for (const id of ids) expect(code).toContain(`id: "${id}"`);
});
