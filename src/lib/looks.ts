/** A look is how Glint appears: theme, layout, colors, lyrics style and visualizer. People share them, so everything in one is checked. */
import { readScene, type Scene } from "@/lib/scene";
import { needsLayerEngine } from "@/lib/visualizer/layers";
import { readVisualizer } from "@/lib/visualizerFile";
import type { AppPrefs, CustomVisualizerPreset } from "@/store/appStore";

/** Raise this only when older versions of Glint would misread a look. Version 2 has visualizers with more kinds of layers and reactions. */
export const LOOK_VERSION = 2;
const MAX_FILE = 16 * 1024;
export const MAX_LOOKS = 100;
export const MAX_NAME = 40;
const MAX_AUTHOR = 32;
const PAGE = "https://glintmedia.app/looks";
/** In links, after the #, which browsers never send to a server. */
const IN_LINK = "look=";

type LookKey =
  | "theme" | "uiStyle" | "accent" | "dynamicColors" | "adaptiveControls" | "glassIntensity" | "customTheme"
  | "widgetLayout" | "coverShape"
  | "ambientLyrics" | "lyricsSize" | "pillSingleLyric" | "animateWidgetLyrics" | "idleIndicator"
  | "backgroundEffect" | "visualizerOptions" | "eqStyle" | "eqBarCount" | "eqMirrored" | "eqPeakCaps";

export type LookSettings = Pick<AppPrefs, LookKey>;

export interface Look {
  name: string;
  author?: string;
  settings: LookSettings;
  /** Only when the background is a custom visualizer. */
  visualizer?: CustomVisualizerPreset;
}

export interface SavedLook extends Look {
  id: string;
  /** Only on this device. Files and links are made from the parts of a `Look`, so this isn't in them. */
  scene?: Scene;
}

type Loose = Record<string, unknown>;
export type Read<T> = (value: unknown, usual: T) => T;

const has = (o: object, key: string) => Object.prototype.hasOwnProperty.call(o, key);

/** As a record, so TypeScript says when a choice is missing here. */
export const oneOf = <T extends string>(all: Record<T, 1>): Read<T> => (v, usual) => (typeof v === "string" && has(all, v) ? (v as T) : usual);
const onOff: Read<boolean> = (v, usual) => (typeof v === "boolean" ? v : usual);
const between = (min: number, max: number): Read<number> => (v, usual) => (typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : usual);
const whole = (min: number, max: number): Read<number> => (v, usual) => Math.round(between(min, max)(v, usual));
const color: Read<string> = (v, usual) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : usual);
const isObject = (v: unknown): v is Loose => typeof v === "object" && v !== null && !Array.isArray(v);
const own = (from: unknown, key: string): unknown => (isObject(from) && has(from, key) ? from[key] : undefined);

/** Reads exactly these parts and nothing else. */
const parts = <T extends object>(readers: { [K in keyof T]: Read<T[K]> }): Read<T> => (v, usual) =>
  Object.fromEntries(Object.keys(readers).map((key) => [key, readers[key as keyof T](own(v, key), usual[key as keyof T])])) as T;

/**
 * What a setting is when a look doesn't say. Links leave these out to stay short, so changing one here
 * changes looks that people already shared. The app's own defaults can change freely.
 */
export const LOOK_USUAL: LookSettings = {
  theme: "dark",
  uiStyle: "material",
  accent: "emerald",
  dynamicColors: true,
  adaptiveControls: true,
  glassIntensity: "rich",
  customTheme: { enabled: false, accentHex: "#1db954", surfaceHex: "", radiusPx: 18, panelOpacity: 0.72, borderWidthPx: 1 },
  widgetLayout: "split-karaoke",
  coverShape: "rounded",
  ambientLyrics: true,
  lyricsSize: "md",
  pillSingleLyric: true,
  animateWidgetLyrics: true,
  idleIndicator: "ellipsis",
  backgroundEffect: "aurora",
  visualizerOptions: { speed: 1, intensity: 1, density: 1, glow: 1, lineWidth: 2.5, colorMode: "album", customColors: ["#1db954", "#8b5cf6", "#0ea5e9"] },
  eqStyle: "bars",
  eqBarCount: 32,
  eqMirrored: true,
  eqPeakCaps: true,
};

/** Numbers go as far as the sliders in Settings do. */
const SETTINGS: { [K in LookKey]: Read<LookSettings[K]> } = {
  theme: oneOf({ dark: 1, light: 1 }),
  uiStyle: oneOf({ classic: 1, glass: 1, material: 1, hardware: 1, brutalist: 1, neumorphic: 1, hifi: 1, swiss: 1, fluent: 1, liquid: 1 }),
  accent: oneOf({ emerald: 1, violet: 1, rose: 1, sky: 1, amber: 1, crimson: 1 }),
  dynamicColors: onOff,
  adaptiveControls: onOff,
  glassIntensity: oneOf({ subtle: 1, rich: 1 }),
  customTheme: parts({
    enabled: onOff,
    accentHex: color,
    surfaceHex: color,
    radiusPx: whole(0, 32),
    panelOpacity: between(0.35, 1),
    borderWidthPx: between(0, 3),
  }),
  widgetLayout: oneOf({ stage: 1, "classic-deck": 1, "split-karaoke": 1, "pill-player": 1, "big-art": 1, "vinyl-card": 1 }),
  coverShape: oneOf({ rounded: 1, square: 1, squircle: 1, circle: 1, vinyl: 1 }),
  ambientLyrics: onOff,
  lyricsSize: oneOf({ sm: 1, md: 1, lg: 1 }),
  pillSingleLyric: onOff,
  animateWidgetLyrics: onOff,
  idleIndicator: oneOf({ ellipsis: 1, eq: 1 }),
  backgroundEffect: oneOf({ aurora: 1, spectrum: 1, wave: 1, rings: 1, embers: 1, radial: 1, starfield: 1, matrix: 1, orb: 1, custom: 1 }),
  visualizerOptions: parts<LookSettings["visualizerOptions"]>({
    speed: between(0.3, 2.4),
    intensity: between(0.3, 2.4),
    density: between(0.4, 2),
    glow: between(0.3, 1.5),
    lineWidth: between(1, 6),
    colorMode: oneOf({ album: 1, accent: 1, rainbow: 1, custom: 1 }),
    customColors: (v, usual) => (Array.isArray(v) ? [color(v[0], usual[0]), color(v[1], usual[1]), color(v[2], usual[2])] : [...usual]),
  }),
  eqStyle: oneOf({ bars: 1, segmented: 1, mirror: 1, dots: 1, wave: 1 }),
  eqBarCount: whole(12, 64),
  eqMirrored: onOff,
  eqPeakCaps: onOff,
};

export const LOOK_KEYS = Object.keys(SETTINGS) as LookKey[];
export const readLookSettings = parts<LookSettings>(SETTINGS);

/** One line without control characters, or ones that turn text around or hide in it. */
const oneLine = (v: unknown, max: number) =>
  typeof v === "string" ? [...v.normalize("NFC").replace(/[\p{C}\p{Zl}\p{Zp}\s]+/gu, " ").trim()].slice(0, max).join("").trim() : "";

/** Every part is read by name and checked, so nothing else in the file gets any further. */
function readLook(v: Loose): Look {
  const settings = readLookSettings(own(v, "settings"), LOOK_USUAL);
  const read = settings.backgroundEffect === "custom" ? readVisualizer(own(v, "visualizer")) : null;
  if (settings.backgroundEffect === "custom" && !read) settings.backgroundEffect = "aurora";
  const name = oneLine(own(v, "name"), MAX_NAME) || "Shared look";
  const author = oneLine(own(v, "author"), MAX_AUTHOR);
  return {
    name,
    ...(author && { author }),
    settings,
    // Its own IDs are of no use here, and could match a visualizer someone made themselves
    ...(read && {
      visualizer: { ...read, id: "look", name: oneLine(read.name, MAX_NAME) || name, author: oneLine(read.author, MAX_AUTHOR) || undefined, layers: read.layers.map((l, i) => ({ ...l, id: `l${i}` })) },
    }),
  };
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(code: string): string {
  const bytes = Uint8Array.from(atob(code.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

/** Only what differs from the usual look. */
function shortened<T extends object>(value: T, usual: T): Partial<T> {
  const entries = Object.entries(value).flatMap(([key, v]) => {
    const other = usual[key as keyof T];
    if (JSON.stringify(v) === JSON.stringify(other)) return [];
    return [[key, isObject(v) && isObject(other) ? shortened(v, other) : v]];
  });
  return Object.fromEntries(entries) as Partial<T>;
}

/** The file, easy to read and to change by hand. */
export function lookFile({ name, author, settings, visualizer }: Look): string {
  // Looks that older versions can still read say so
  const version = visualizer && needsLayerEngine(visualizer) ? 2 : 1;
  return JSON.stringify({ app: "glint", type: "look", version, name, author, settings: shortened(settings, LOOK_USUAL), visualizer }, null, 2);
}

export const lookCode = (look: Look): string => toBase64Url(JSON.stringify(JSON.parse(lookFile(look))));
export const lookLink = (look: Look): string => `${PAGE}#${IN_LINK}${lookCode(look)}`;

/** The code after the # of an address, if there is one. */
export function codeInAddress(address: string): string | null {
  const at = address.indexOf(`#${IN_LINK}`);
  return at < 0 ? null : address.slice(at + 1 + IN_LINK.length);
}

/** Reads a file, link or code, or throws an error that can be shown as it is. */
export function parseLook(text: string): Look {
  const wrong = "This isn't a Glint look, or part of it is missing.";
  if (text.length > MAX_FILE) throw new Error("This is too large to be a Glint look.");
  let v: unknown;
  try {
    const trimmed = text.replace(/^\uFEFF/, "").trim();
    // Chat apps can break long links into lines
    v = JSON.parse(trimmed.startsWith("{") ? trimmed : fromBase64Url((codeInAddress(trimmed) ?? trimmed).replace(/\s+/g, "")));
  } catch {
    throw new Error(wrong);
  }
  const version = own(v, "version");
  if (!isObject(v) || own(v, "app") !== "glint" || own(v, "type") !== "look" || !Number.isInteger(version) || (version as number) < 1) throw new Error(wrong);
  if ((version as number) > LOOK_VERSION) throw new Error("This look is from a newer version of Glint. Update Glint, then try again.");
  return readLook(v);
}

/** The look Glint has now. */
export function lookFrom(prefs: AppPrefs, name: string): Look {
  const visualizer = prefs.customVisualizers.find((v) => v.id === prefs.activeCustomVisualizerId) ?? prefs.customVisualizers[0];
  return readLook({ name, settings: prefs, visualizer });
}

export const sameLook = (a: Look, b: Look): boolean => {
  const [mine, theirs] = [a, b].map(({ settings, visualizer: v }) => JSON.stringify([settings, v?.layers, v?.palette, v?.zoom, v?.twist, v?.bloom]));
  return mine === theirs;
};

/** Everything about a visualizer except its ids, to tell whether two are the same. */
const visualizerContent = ({ id: _id, layers, ...rest }: CustomVisualizerPreset) =>
  JSON.stringify([rest.name, rest.backgroundFade, rest.blendMode, rest.useAlbumColors, rest.palette, rest.zoom, rest.twist, rest.bloom, layers.map(({ id: _layer, ...l }) => Object.entries(l).sort())]);

/** What to keep of an imported visualizer. One with the same id may have been changed since, so that one stays as it is. */
export function importedVisualizer(list: CustomVisualizerPreset[], read: CustomVisualizerPreset, newId: string): CustomVisualizerPreset {
  const known = list.find((v) => visualizerContent(v) === visualizerContent(read));
  return known ?? (list.some((v) => v.id === read.id) ? { ...read, id: newId } : read);
}

/** What applying a look changes. Its visualizer is added next to the person's own, once. */
export function lookPrefs(look: Look, current: Pick<AppPrefs, "customVisualizers">, newId: string): Partial<AppPrefs> {
  const { settings, visualizer } = look;
  if (!visualizer) return { ...settings };
  const known = current.customVisualizers.find((v) => visualizerContent(v) === visualizerContent(visualizer));
  return {
    ...settings,
    activeCustomVisualizerId: known?.id ?? newId,
    ...(!known && { customVisualizers: [...current.customVisualizers, { ...visualizer, id: newId }] }),
  };
}

/** Everything a look can change, as it is now, to go back to. */
export function prefsBefore(prefs: AppPrefs): Partial<AppPrefs> {
  const keys: (keyof AppPrefs)[] = [...LOOK_KEYS, "customVisualizers", "activeCustomVisualizerId"];
  return Object.fromEntries(keys.map((key) => [key, prefs[key]]));
}

/** Saved looks from the settings or a backup. */
export function readSavedLooks(saved: unknown): SavedLook[] {
  if (!Array.isArray(saved)) return [];
  const ids = new Set<string>();
  return saved.slice(0, MAX_LOOKS).flatMap((v) => {
    const id = own(v, "id");
    if (!isObject(v) || typeof id !== "string" || !id || id.length > 80 || ids.has(id)) return [];
    ids.add(id);
    const scene = readScene(own(v, "scene"));
    return [{ id, ...readLook(v), ...(scene && { scene }) }];
  });
}

/** Restoring a backup brings looks back without deleting newer ones. */
export function mergeLooks(current: SavedLook[], saved: SavedLook[]): SavedLook[] {
  const theirs = new Map(saved.map((l) => [l.id, l]));
  const known = new Set(current.map((l) => l.id));
  return [...current.map((l) => theirs.get(l.id) ?? l), ...saved.filter((l) => !known.has(l.id))].slice(0, MAX_LOOKS);
}
