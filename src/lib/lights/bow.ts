/** Warm gold passes once along the lights when the milestone card shows. */
import { mayReach } from "@/lib/dev/simulating";
import { invoke } from "@/lib/ipc";
import { isMainWindow } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

const BOW_MS = 4000;

/**
 * It's one of the small surprises, so it follows the same settings. The app leaves it out by itself with reduced motion,
 * and ends it at a pause. Only a new song with the same cover is something it can't know.
 */
export function bowLights() {
  const { surprises, animationPreset } = useAppStore.getState();
  if (!isMainWindow() || !surprises || animationPreset === "minimal" || !mayReach("lights")) return;
  const send = (on: boolean) => void invoke("set_lights_bow", { on }).catch((e) => console.warn("Lights:", e));
  const song = usePlayerStore.getState().track?.id;
  send(true);
  const stop = usePlayerStore.subscribe(({ track }) => {
    if (track?.id === song) return;
    done();
    send(false);
  });
  const timer = setTimeout(stop, BOW_MS);
  const done = () => {
    clearTimeout(timer);
    stop();
  };
}
