/** Checks settings that were saved or come from a backup. Anything that can't be right becomes the usual value. */
import { oneOf, type Read, readLookSettings } from "@/lib/looks";
import { readObsConfig } from "@/lib/obs";
import { readVisualizer } from "@/lib/visualizerFile";
import type { AppPrefs, CustomVisualizerPreset } from "@/store/appStore";

/**
 * Settings that stay out of backups, because people share those. The key is a password, the rest decides where
 * the key goes and what Glint tells others. Restoring a backup leaves them as they are.
 */
export const PRIVATE_SETTINGS = [
  "soloistApiKey", "soloistWsUrl", "soloistAutoStart", "soloistRememberKey", "nerdCredits", "onlineCredits", "discordStatus",
] as const satisfies readonly (keyof AppPrefs)[];

const isPrivate = (key: string) => (PRIVATE_SETTINGS as readonly string[]).includes(key);

export const withoutPrivate = (settings: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(settings).filter(([key]) => !isPrivate(key)));

/** In 0.6 and older, one switch covered BPM, key and credits. It only did something while Stats for nerds was on. */
export const readOnlineCredits = (saved: Partial<AppPrefs>): boolean =>
  typeof saved.onlineCredits === "boolean" ? saved.onlineCredits : saved.nerdStats === true && saved.nerdCredits === true;

const STYLES = { classic: 1, glass: 1, material: 1, hardware: 1, brutalist: 1, neumorphic: 1, hifi: 1, swiss: 1, fluent: 1, liquid: 1 } as const;
const SHAPES = { rounded: 1, square: 1, squircle: 1, circle: 1, vinyl: 1 } as const;

const finite: Read<number> = (v, usual) => (typeof v === "number" && Number.isFinite(v) ? v : usual);
const color: Read<string> = (v, usual) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : usual);

/** The rest of the settings that aren't simply on or off. Looks and the overlay have their own checks. */
const CHECKS = {
  deskThingLayout: oneOf({ stage: 1, "classic-deck": 1, "split-karaoke": 1, "pill-player": 1, "big-art": 1, "vinyl-card": 1 }),
  miniLayout: oneOf({ bar: 1, card: 1, large: 1 }),
  miniStyle: oneOf({ same: 1, ...STYLES }),
  miniShape: oneOf({ same: 1, ...SHAPES }),
  miniOpacity: oneOf({ auto: 1, clear: 1, medium: 1, solid: 1 }),
  visualizerFps: oneOf({ "30": 1, "60": 1, max: 1 }),
  evenVolume: oneOf({ off: 1, song: 1, album: 1 }),
  eqPreset: oneOf({ flat: 1, "bass-boost": 1, vocal: 1, "v-shape": 1, lofi: 1, custom: 1 }),
  eqBands: (v, usual) => (Array.isArray(v) && v.length === 5 && v.every((n) => typeof n === "number" && Number.isFinite(n)) ? (v as AppPrefs["eqBands"]) : usual),
  animationPreset: oneOf({ expressive: 1, smooth: 1, minimal: 1 }),
  romanizedLyrics: oneOf({ off: 1, below: 1, instead: 1 }),
  lyricsOffsetMs: finite,
  appIcon: oneOf({ "prism-play": 1, "vinyl-glint": 1, "sonic-prism": 1, "radial-halo": 1, "tactile-deck": 1 }),
  appIconColor: color,
  dockBrightness: oneOf({ phone: 1, dim: 1, medium: 1, bright: 1 }),
} satisfies { [K in keyof AppPrefs]?: Read<AppPrefs[K]> };

/** Every setting that Glint would trip over when it holds something else. */
export function readChoices(saved: Partial<AppPrefs>, usual: AppPrefs): Partial<AppPrefs> {
  const checked = Object.entries(CHECKS).map(([key, read]) => [key, (read as Read<unknown>)(saved[key as keyof AppPrefs], usual[key as keyof AppPrefs])]);
  return { ...readLookSettings(saved, usual), ...readObsConfig(saved), ...(Object.fromEntries(checked) as Partial<AppPrefs>) };
}

/** Visualizers from a backup. One without any layers yet is fine here, unlike in a file that's shared. */
export function readVisualizers(saved: unknown): CustomVisualizerPreset[] {
  if (!Array.isArray(saved)) return [];
  return saved.flatMap((v) => {
    if (typeof v?.id !== "string" || !v.id || !Array.isArray(v.layers)) return [];
    if (v.layers.length > 0) return readVisualizer(v) ?? [];
    const read = readVisualizer({ ...v, layers: [{}] });
    return read ? [{ ...read, layers: [] }] : [];
  });
}
