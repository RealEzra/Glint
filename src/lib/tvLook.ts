/** The look of the TV window, when it isn't the same as Glint's. It only holds what was changed in the window's menu. */
import { LOOK_KEYS, LOOK_USUAL, type LookSettings, readLookSettings } from "@/lib/looks";
import { readVisualizer } from "@/lib/visualizerFile";
import type { AppPrefs, CustomVisualizerPreset } from "@/store/appStore";

export interface TvLook {
  settings: Partial<LookSettings>;
  /** Only when a look brought its own. */
  visualizer?: CustomVisualizerPreset;
}

const VISUALIZER_ID = "tv-look";

const pick = (from: object, keys: readonly string[]) => Object.fromEntries(Object.entries(from).filter(([key]) => keys.includes(key)));

/** Null means the same as Glint. */
export function readTvLook(saved: string | null): TvLook | null {
  try {
    const { settings, visualizer } = JSON.parse(saved ?? "null") as { settings: object; visualizer?: unknown };
    const keys = Object.keys(settings);
    const own = readVisualizer(visualizer);
    return { settings: pick(readLookSettings(settings, LOOK_USUAL), keys), ...(own && { visualizer: { ...own, id: VISUALIZER_ID } }) };
  } catch {
    return null;
  }
}

/** Glint's settings with the window's own look over them. */
export function withTvLook(prefs: AppPrefs, look: TvLook | null): AppPrefs {
  if (!look) return prefs;
  return {
    ...prefs,
    ...look.settings,
    ...(look.visualizer && { customVisualizers: [...prefs.customVisualizers, look.visualizer], activeCustomVisualizerId: VISUALIZER_ID }),
  };
}

/** Splits a change into what's only for this window, and the rest that's for all of Glint. */
export function splitForTv(patch: Partial<AppPrefs>, look: TvLook | null, shown: CustomVisualizerPreset[]): { look: TvLook | null; rest: Partial<AppPrefs> } {
  const { customVisualizers, activeCustomVisualizerId, ...others } = patch;
  const settings = pick(others, LOOK_KEYS) as Partial<LookSettings>;
  const rest = Object.fromEntries(Object.entries(others).filter(([key]) => !(key in settings))) as Partial<AppPrefs>;
  const visualizer = (activeCustomVisualizerId && (customVisualizers ?? shown).find((v) => v.id === activeCustomVisualizerId)) || look?.visualizer;
  if (Object.keys(settings).length === 0) return { look, rest };
  return { look: { settings: { ...look?.settings, ...settings }, ...(visualizer && { visualizer: { ...visualizer, id: VISUALIZER_ID } }) }, rest };
}
