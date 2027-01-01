// The looks that can be changed on the Car Thing itself, and the DeskThing settings they're kept in.
const SETTING_OF = {
  uiStyle: "ui_style",
  widgetLayout: "widget_layout",
  coverShape: "cover_shape",
  pillSingleLyric: "pill_single_lyric",
  animateWidgetLyrics: "animate_widget_lyrics",
  idleIndicator: "idle_indicator",
  showOnScreenControls: "show_on_screen_controls",
  animationPreset: "animation_preset",
  lowGpuMode: "low_gpu_mode",
} as const;

type PrefKey = keyof typeof SETTING_OF;
const KEYS = Object.keys(SETTING_OF) as PrefKey[];

export const pickPrefs = <T extends Record<PrefKey, unknown>>(state: T): Pick<T, PrefKey> =>
  Object.fromEntries(KEYS.map((key) => [key, state[key]])) as Pick<T, PrefKey>;

/** DeskThing's settings with these looks in them. Everything else stays as it was. */
export function withPrefs<S extends Record<string, { value?: unknown }>>(settings: S, prefs: Record<PrefKey, unknown>): S {
  const next: Record<string, { value?: unknown }> = { ...settings };
  for (const key of KEYS) {
    const setting = next[SETTING_OF[key]];
    if (setting) next[SETTING_OF[key]] = { ...setting, value: prefs[key] };
  }
  return next as S;
}
