import type { Lights } from "@/lib/lights/lights";
import { invoke } from "@/lib/native";
import { hasDesktopPages } from "@/lib/runtime";
import { readScene, type Scene, type SceneLights, sceneNames, type SceneSound } from "@/lib/scene";
import { useAppStore } from "@/store/appStore";

const onlyLights = ({ enabled, mode, brightness }: Lights): SceneLights => ({ enabled, mode, brightness });

/** Null when there are none here. */
async function findLights(): Promise<Lights | null> {
  if (!hasDesktopPages()) return null;
  const lights = await invoke<Lights>("get_lights").catch(() => null);
  return lights && lights.devices.length > 0 ? lights : null;
}

export async function lightsNow(): Promise<SceneLights | null> {
  const lights = await findLights();
  return lights && onlyLights(lights);
}

export function soundNow(): SceneSound {
  const { equalizerOn, equalizerGains } = useAppStore.getState();
  return { equalizerOn, equalizerGains };
}

/** The same parts as before, the way they are now. */
export async function sceneNow(parts: Scene): Promise<Scene | undefined> {
  // Without lights here, what was remembered stays
  const lights = parts.lights && ((await lightsNow()) ?? parts.lights);
  return readScene({ lights, sound: parts.sound && soundNow() });
}

async function saveLights(wanted: SceneLights): Promise<SceneLights | null> {
  const lights = await findLights();
  if (!lights) return null;
  await invoke("save_lights", { changes: { ...lights, ...wanted } });
  return onlyLights(lights);
}

/** Sets the lights and the equalizer. Says what changed, and how to go back. */
export async function applyScene(scene: Scene): Promise<{ changed: string; problem?: string; undo: () => void }> {
  const sound = scene.sound && soundNow();
  if (scene.sound) useAppStore.getState().applyPrefs(scene.sound);
  let lights: SceneLights | null = null;
  let problem: string | undefined;
  try {
    lights = scene.lights ? await saveLights(scene.lights) : null;
  } catch (e) {
    problem = e instanceof Error ? e.message : String(e);
  }
  return {
    changed: sceneNames(lights, sound),
    problem,
    undo: () => {
      if (sound) useAppStore.getState().applyPrefs(sound);
      if (lights) void saveLights(lights).catch(() => {});
    },
  };
}
