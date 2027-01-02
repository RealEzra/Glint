/** Opens the place where something can be seen, so a simulation never seems to do nothing. */
import { type AppPrefs, useAppStore } from "@/store/appStore";
import { useStudioStore } from "@/lib/studio/studioStore";
import { useMessageStore } from "@/store/messageStore";

const app = useAppStore.getState;

export const say = (text: string) => useMessageStore.getState().show(text);

/** Changes settings without saving them. At the end they're saved as they were, in case something else saved them meanwhile. */
export function lend(patch: Partial<AppPrefs>): () => void {
  const before = app();
  const old = Object.fromEntries((Object.keys(patch) as (keyof AppPrefs)[]).map((key) => [key, before[key]])) as Partial<AppPrefs>;
  app().tryPrefs(patch);
  return () => void app().applyPrefs(old);
}

/** The Ambient player. Gives back what closes it again, unless it was open before. */
export function ambient(patch: Partial<AppPrefs> = {}): () => void {
  const was = app().ambientOpen;
  const back = lend(patch);
  app().setAmbientOpen(true);
  return () => {
    back();
    if (!was) app().setAmbientOpen(false);
  };
}

export function page(route: Parameters<ReturnType<typeof app>["navigate"]>[0]) {
  app().setAmbientOpen(false);
  app().navigate(route);
}

/** Waits for something that was started to get going. False when it takes too long. */
export async function until(ready: () => unknown, within = 8000): Promise<boolean> {
  for (const end = Date.now() + within; Date.now() < end; await new Promise((done) => setTimeout(done, 100))) if (await ready()) return true;
  return false;
}

/** With this tool first, so nobody has to look for it. */
export function openStudio(tool: "spectrum" | "tape" | "keys"): () => void {
  const { rack } = useStudioStore.getState();
  useStudioStore.setState({ rack: [tool, ...rack.filter((t) => t !== tool)] });
  page({ type: "studio" });
  return () => useStudioStore.setState({ rack });
}

/** Someone pressed Stop while it was still starting. Nothing went wrong, so nobody is told. */
export class Stopped extends Error {}

/** It takes twelve minutes, which nobody wants to wait for here. */
export function hurrySunrise() {
  for (const animation of document.querySelector(".party-sunrise")?.getAnimations({ subtree: true }) ?? []) animation.playbackRate = 36;
}
