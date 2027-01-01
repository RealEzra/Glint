import { create } from "zustand";
import { DEFAULT_RACK, readStudio, type StudioSettings } from "@/lib/studio/tools";

const KEY = "glint_studio_v1";

interface StudioStore extends StudioSettings {
  change: (patch: Partial<StudioSettings>) => void;
  resetRack: () => void;
}

function load(): StudioSettings {
  try {
    return readStudio(localStorage.getItem(KEY));
  } catch {
    return readStudio(null);
  }
}

/** How the Studio is set up. It's saved on this device. */
export const useStudioStore = create<StudioStore>((set, get) => ({
  ...load(),
  change: (patch) => {
    set(patch);
    const { rack, tapeLook, vuReference, sweepMs, scopeView, tubes } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify({ rack, tapeLook, vuReference, sweepMs, scopeView, tubes } satisfies StudioSettings));
    } catch {
      // It still works until Glint closes
    }
  },
  resetRack: () => get().change({ rack: DEFAULT_RACK }),
}));
