/** Small surprises on the lights: gold at a milestone, and a candle that burns down after the last song. */
import { mayReach } from "@/lib/dev/simulating";
import { invoke } from "@/lib/ipc";
import { isMainWindow } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

const BOW_MS = 4000;

/** Both are small surprises, so they follow the same settings. The app leaves them out by itself with reduced motion. */
function maySurprise() {
  const { surprises, animationPreset } = useAppStore.getState();
  return isMainWindow() && surprises && animationPreset !== "minimal" && mayReach("lights");
}

/** The needle left the last song, and the lights burn down with it like a candle. A new song lights them again. */
export function sinkLights() {
  if (maySurprise()) void invoke("set_lights_sink").catch((e) => console.warn("Lights:", e));
}

/** The app ends it by itself at a pause. Only a new song with the same cover is something it can't know. */
export function bowLights() {
  if (!maySurprise()) return;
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
