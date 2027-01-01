import { useEffectPrefs } from "@/lib/effects/prefs";
import { useAppStore, type WidgetLayout } from "@/store/appStore";
import { useEffectsStore } from "@/store/effectsStore";

/** How the Ambient player looked before karaoke. Saved, because Glint could close in the middle of a song. */
const BEFORE_KEY = "glint_karaoke_before";

/** Turns the singer down and shows large lyrics. */
export function startKaraoke() {
  const { widgetLayout, ambientLyrics, setWidgetLayout, setAmbientLyrics, setAmbientOpen } = useAppStore.getState();
  try {
    localStorage.setItem(BEFORE_KEY, JSON.stringify({ widgetLayout, ambientLyrics }));
  } catch {
    // The layout just stays
  }
  if (widgetLayout !== "stage") setWidgetLayout("stage");
  if (!ambientLyrics) setAmbientLyrics(true);
  setAmbientOpen(true);
  useEffectsStore.getState().setEffects({ lessVocals: useEffectPrefs.getState().karaoke });
}

export const stopKaraoke = () => useEffectsStore.getState().setEffects({ lessVocals: 0 });

/** Brings back the layout from before karaoke, unless someone picked another one meanwhile. */
export function restoreLayout() {
  const saved = localStorage.getItem(BEFORE_KEY);
  if (!saved) return;
  localStorage.removeItem(BEFORE_KEY);
  const { widgetLayout, setWidgetLayout, setAmbientLyrics } = useAppStore.getState();
  if (widgetLayout !== "stage") return;
  try {
    const before = JSON.parse(saved) as { widgetLayout: WidgetLayout; ambientLyrics: boolean };
    if (before.widgetLayout !== "stage") setWidgetLayout(before.widgetLayout);
    if (!before.ambientLyrics) setAmbientLyrics(false);
  } catch {
    // Nothing to go back to
  }
}
