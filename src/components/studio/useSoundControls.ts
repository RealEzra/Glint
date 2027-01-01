import { isAndroidRuntime } from "@/lib/runtime";
import { usePlayerStore } from "@/store/playerStore";

/** Whether tools may change the sound. That only works for songs Glint plays itself on a computer. */
export const useSoundControls = () => usePlayerStore((s) => s.localActive) && !isAndroidRuntime();
