import { canPlayLocal, isAndroidRuntime } from "@/lib/runtime";
import { usePlayerStore } from "@/store/playerStore";

/** Whether the effects can be heard now: Glint has to play the song itself, on a computer. */
export const effectsWork = (localActive = usePlayerStore.getState().localActive) => localActive && canPlayLocal() && !isAndroidRuntime();

export const useEffectsWork = () => usePlayerStore((s) => effectsWork(s.localActive));
