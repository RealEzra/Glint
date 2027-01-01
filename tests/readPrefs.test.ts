import { expect, test } from "bun:test";
import { createBackup, parseBackup } from "../src/lib/backup/backup";
import { LOOK_USUAL } from "../src/lib/looks";
import { OBS_DEFAULTS } from "../src/lib/obs";
import { PRIVATE_SETTINGS, readChoices, readOnlineCredits, readVisualizers } from "../src/lib/readPrefs";
import { DEFAULT_CUSTOM_VISUALIZERS } from "../src/lib/visualizer/templates";
import type { AppPrefs } from "../src/store/appStore";

const usual = {
  ...LOOK_USUAL,
  ...OBS_DEFAULTS,
  deskThingLayout: "split-karaoke", miniLayout: "card", miniStyle: "same", miniShape: "same", miniOpacity: "auto", visualizerFps: "30", evenVolume: "off",
  eqPreset: "flat", eqBands: [1, 1, 1, 1, 1], animationPreset: "smooth", romanizedLyrics: "off", lyricsOffsetMs: 0, appIcon: "radial-halo", appIconColor: "#1db954",
  dockBrightness: "phone",
} as unknown as AppPrefs;

test("a backup with broken settings can't stop Glint from starting", () => {
  const bad = {
    customTheme: { enabled: true, panelOpacity: "bad", radiusPx: null, borderWidthPx: 1e9, accentHex: "red" },
    visualizerOptions: { lineWidth: "x", customColors: ["#ffffff"] },
    uiStyle: "toString", miniLayout: "huge", eqBands: [1, 2, "3", 4, 5], obsScale: 900, appIcon: "none", dockBrightness: "__proto__",
  } as unknown as Partial<AppPrefs>;
  const read = readChoices(bad, usual);
  expect(read.customTheme).toEqual({ ...usual.customTheme, enabled: true, borderWidthPx: 3 });
  expect(read.visualizerOptions).toEqual({ ...usual.visualizerOptions, customColors: ["#ffffff", "#8b5cf6", "#0ea5e9"] });
  expect(read).toMatchObject({ uiStyle: usual.uiStyle, miniLayout: "card", eqBands: [1, 1, 1, 1, 1], obsScale: 2, appIcon: "radial-halo", dockBrightness: "phone" });
});

test("settings that are fine stay exactly as they are", () => {
  const mine = {
    customTheme: { enabled: true, accentHex: "#ff2e93", surfaceHex: "", radiusPx: 32, panelOpacity: 0.35, borderWidthPx: 0.5 },
    uiStyle: "liquid", miniStyle: "hifi", miniShape: "vinyl", eqBands: [0.2, 2.2, 1, 1, 1], lyricsOffsetMs: -350, obsRadius: 0, appIconColor: "#ABCDEF", visualizerFps: "max",
  } as Partial<AppPrefs>;
  expect(readChoices(mine, usual)).toMatchObject(mine);
  expect(readChoices({}, usual)).toEqual(readChoices(usual, usual));
});

test("visualizers from a backup are checked, and ones without layers stay", () => {
  const [first] = DEFAULT_CUSTOM_VISUALIZERS;
  expect(readVisualizers(DEFAULT_CUSTOM_VISUALIZERS)).toEqual(DEFAULT_CUSTOM_VISUALIZERS);
  expect(readVisualizers([{ ...first, layers: [] }])).toEqual([{ ...first, layers: [] }]);
  expect(readVisualizers([null, 5, { id: 5, layers: [] }, { id: "x" }])).toEqual([]);
  expect(readVisualizers([{ ...first, palette: "red", layers: [{ type: "bars", scale: "big" }] }])[0].layers[0].scale).toBe(1);
});

test("a backup neither holds nor brings in what decides over the key and privacy", () => {
  const settings = {
    theme: "light", soloistApiKey: "k", soloistWsUrl: "wss://example.com", soloistAutoStart: true, soloistRememberKey: false, nerdCredits: true, onlineCredits: true, discordStatus: true,
  };
  const data = { settings, notes: {}, songLyrics: {}, pinned: [], plays: [], playlists: { favorites: [], playlists: [] } };
  const raw = createBackup(data, "0.6.0");
  for (const key of PRIVATE_SETTINGS) expect(raw).not.toContain(key);
  // One from an older version, which still had them
  expect(parseBackup(JSON.stringify({ ...JSON.parse(raw), settings }), "0.6.0").settings).toEqual({ theme: "light" });
});

test("only people who looked credits up before start with it on", () => {
  expect(readOnlineCredits({ nerdStats: true, nerdCredits: true })).toBe(true);
  // The old switch did nothing while Stats for nerds was off
  expect(readOnlineCredits({ nerdStats: false, nerdCredits: true })).toBe(false);
  expect(readOnlineCredits({})).toBe(false);
  // Once there are two switches, each only counts for itself
  expect(readOnlineCredits({ nerdStats: true, nerdCredits: true, onlineCredits: false })).toBe(false);
  expect(readOnlineCredits({ nerdCredits: false, onlineCredits: true })).toBe(true);
});
