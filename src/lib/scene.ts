/**
 * What a saved look can remember besides how Glint looks: the lights and the equalizer. It stays with looks on this
 * device. Links and files leave it out, so nobody else's lights or sound ever change. Which lights there are, their
 * addresses and their keys aren't in here either.
 */
import type { LightMode, Lights } from "@/lib/lights/lights";
import { readGains } from "@/lib/local/sound";
import type { AppPrefs } from "@/store/appStore";

export type SceneLights = Pick<Lights, "enabled" | "mode" | "brightness">;
export type SceneSound = Pick<AppPrefs, "equalizerOn" | "equalizerGains">;

export interface Scene {
  lights?: SceneLights;
  sound?: SceneSound;
}

const MODES: Record<LightMode, 1> = { calm: 1, beat: 1, spectrum: 1 };

/** From the settings or a backup. Only what's named here gets through. */
export function readScene(saved: unknown): Scene | undefined {
  const { lights, sound } = (saved ?? {}) as { lights?: Partial<SceneLights>; sound?: Partial<SceneSound> };
  const scene: Scene = {};
  if (typeof lights?.enabled === "boolean" && typeof lights.brightness === "number" && lights.mode && Object.keys(MODES).includes(lights.mode)) {
    scene.lights = { enabled: lights.enabled, mode: lights.mode, brightness: Math.min(1, Math.max(0.05, lights.brightness || 0.05)) };
  }
  if (typeof sound?.equalizerOn === "boolean") scene.sound = { equalizerOn: sound.equalizerOn, equalizerGains: readGains(sound.equalizerGains) };
  return scene.lights || scene.sound ? scene : undefined;
}

export const sceneNames = (lights: unknown, sound: unknown) => [lights && "lights", sound && "equalizer"].filter(Boolean).join(" and ");
/** "lights and equalizer", for sentences. */
export const sceneParts = (scene: Scene | undefined): string => sceneNames(scene?.lights, scene?.sound);
