/** The lights follow what someone does to the song by hand: they draw in with a build-up, and turn with the record. */
import { mayReach } from "@/lib/dev/simulating";
import { invoke } from "@/lib/ipc";
import { BUILD_EVENT, type BuildDetail } from "@/lib/local/buildUp";
import { SCRATCH_EVENT, type ScratchDetail } from "@/lib/local/scratch";

/** Lights show about this many pictures a second. */
const HAND_MS = 50;

const tell = (command: string, args: Record<string, unknown>) => {
  if (mayReach("lights")) void invoke(command, args).catch((e) => console.warn("Lights:", e));
};

/** Returns a way to stop. */
export function followHands(): () => void {
  let speed: number | null = null;
  let timer: number | undefined;
  let sentAt = -Infinity;
  const send = () => {
    window.clearTimeout(timer);
    timer = undefined;
    sentAt = performance.now();
    tell("set_lights_hand", { speed });
  };
  const onBuild = (e: Event) => {
    const { phase, ms } = (e as CustomEvent<BuildDetail>).detail;
    tell("set_lights_build", { phase, ms: Math.round(ms) });
  };
  const onScratch = (e: Event) => {
    const held = speed !== null;
    speed = (e as CustomEvent<ScratchDetail>).detail.speed;
    if (speed === null) return held && send();
    timer ??= window.setTimeout(send, Math.max(0, sentAt + HAND_MS - performance.now()));
  };
  window.addEventListener(BUILD_EVENT, onBuild);
  window.addEventListener(SCRATCH_EVENT, onScratch);
  return () => {
    window.removeEventListener(BUILD_EVENT, onBuild);
    window.removeEventListener(SCRATCH_EVENT, onScratch);
    window.clearTimeout(timer);
    if (speed !== null) tell("set_lights_hand", { speed: null });
  };
}
