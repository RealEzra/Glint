import { create } from "zustand";
import { DEFAULT_RACK, readStudio, type StudioSettings } from "@/lib/studio/tools";

const KEY = "glint_studio_v1";
/** A knob that turns changes things many times a second, and saving each time would hold up the notes. */
const SAVE_MS = 300;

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

let waiting: ReturnType<typeof setTimeout> | undefined;
function save() {
  if (waiting === undefined) return;
  clearTimeout(waiting);
  waiting = undefined;
  const { change: _, resetRack: __, ...settings } = useStudioStore.getState();
  try {
    localStorage.setItem(KEY, JSON.stringify(settings satisfies StudioSettings));
  } catch {
    // It still works until Glint closes
  }
}
if (typeof window !== "undefined") window.addEventListener?.("pagehide", save);

/** How the Studio is set up. It's saved on this device. */
export const useStudioStore = create<StudioStore>((set, get) => ({
  ...load(),
  change: (patch) => {
    set(patch);
    waiting ??= setTimeout(save, SAVE_MS);
  },
  resetRack: () => get().change({ rack: DEFAULT_RACK }),
}));
