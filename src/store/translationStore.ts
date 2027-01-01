import { create } from "zustand";
import { keep } from "@/lib/keep";
import { LANGUAGES, usualLanguage } from "@/lib/lyrics/translate";

interface TranslationSettings {
  on: boolean;
  /** Checked by `readServer`. Empty until someone enters one. */
  server: string;
  apiKey: string;
  target: string;
}

/**
 * Kept apart from the settings, so the key never ends up in a backup. The rest stays out too, or restoring
 * someone's backup could send lyrics to a server that nobody chose on this device.
 */
const KEY = "glint_lyrics_translation";

function load(): TranslationSettings {
  const usual = { on: false, server: "", apiKey: "", target: usualLanguage(globalThis.navigator?.language ?? "en") };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<TranslationSettings> | null;
    if (!saved) return usual;
    return {
      on: saved.on === true,
      server: typeof saved.server === "string" ? saved.server : "",
      apiKey: typeof saved.apiKey === "string" ? saved.apiKey : "",
      target: saved.target && saved.target in LANGUAGES ? saved.target : usual.target,
    };
  } catch {
    return usual;
  }
}

interface TranslationStore extends TranslationSettings {
  change: (patch: Partial<TranslationSettings>) => void;
}

export const useTranslationStore = create<TranslationStore>((set, get) => ({
  ...load(),
  change: (patch) => {
    set(patch);
    const { on, server, apiKey, target } = get();
    keep(KEY, JSON.stringify({ on, server, apiKey, target }));
  },
}));

// The mini widget is a window of its own
globalThis.window?.addEventListener("storage", (e) => {
  if (e.key === KEY) useTranslationStore.setState(load());
});
