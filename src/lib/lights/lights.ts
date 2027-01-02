import { mayReach, subscribeSimulations } from "@/lib/dev/simulating";
import { invoke } from "@/lib/ipc";
import { followHands } from "@/lib/lights/hands";
import { coverLightColors, type LightColors } from "@/lib/lights/palette";
import { usePlayerStore } from "@/store/playerStore";

export type LightKind = "openrgb" | "hass" | "wled" | "hue" | "dirigera" | "lifx" | "govee";
export type LightMode = "calm" | "beat" | "spectrum";
export type LightIdle = "normal" | "dim" | "dark";

export interface LightPart {
  id: string;
  name: string;
  leds: number;
  note: "" | "no-size" | "no-direct" | "no-dim" | "warmth" | "brightness";
}

export interface LightDevice {
  id: string;
  kind: LightKind;
  address: string;
  name: string;
  on: boolean;
  brightness: number;
  /** Its own style. Null follows the one for all lights. */
  mode: LightMode | null;
  parts: LightPart[];
  /** Null until someone chooses: all parts of a device, but none of a hub. */
  used: string[] | null;
  status: { state: "" | "off" | "waiting" | "connecting" | "on" | "problem"; message: string | null };
}

export interface Lights {
  enabled: boolean;
  mode: LightMode;
  idle: LightIdle;
  brightness: number;
  devices: LightDevice[];
  /** Whether sound reaches Glint right now. */
  hears: boolean;
}

export interface FoundLight {
  kind: LightKind;
  name: string;
  address: string;
}

export const isHub = (kind: LightKind) => kind === "hass" || kind === "hue" || kind === "dirigera";

/** Parts that Glint can change. */
export const canUse = ({ note }: LightPart) => note !== "no-size" && note !== "no-direct" && note !== "no-dim";

export function usedParts({ kind, parts, used }: Pick<LightDevice, "kind" | "parts" | "used">): string[] {
  const usable = parts.filter(canUse).map((p) => p.id);
  return used ? usable.filter((id) => used.includes(id)) : isHub(kind) ? [] : usable;
}

export function togglePart(device: Pick<LightDevice, "kind" | "parts" | "used">, id: string, on: boolean): string[] {
  const rest = usedParts(device).filter((p) => p !== id);
  return on ? [...rest, id] : rest;
}

/** What a light's card says. What someone still has to do comes before what the light does. */
export function shownState(device: Pick<LightDevice, "kind" | "parts" | "used" | "on" | "status">, enabled: boolean) {
  if (!device.on) return device.status.state;
  if (isHub(device.kind) && usedParts(device).length === 0) return "choose";
  return enabled ? device.status.state : "all-off";
}

/** Party mode. The lights fade around between these three in 48 seconds, which passes every color of the rainbow. */
const RAINBOW: LightColors = ["#ff0000", "#00ff00", "#0000ff"];
let rainbow = false;
let sendAgain: (() => void) | null = null;

/** Shows the rainbow instead of the album's colors, for as long as party mode is on. */
export function setRainbowLights(on: boolean) {
  rainbow = on;
  sendAgain?.();
}

/** Tells the lights about each song until it's stopped. The rest happens in Rust, so it goes on in the background. */
export function startLights(reducedMotion: boolean): () => void {
  let sent = "";
  let cover: string | null = null;
  let colors: LightColors | null = null;
  const send = (playing: boolean) => {
    const song = { colors: rainbow ? RAINBOW : colors, playing, reducedMotion };
    if (JSON.stringify(song) === sent) return;
    sent = JSON.stringify(song);
    invoke("set_lights_song", song).catch((e) => console.warn("Lights:", e));
  };
  const look = () => {
    const { track, isPlaying } = usePlayerStore.getState();
    const url = track?.coverUrl ?? null;
    if (url !== cover) {
      cover = url;
      if (!url) colors = null;
      else {
        void coverLightColors(url).then((found) => {
          if (cover !== url) return;
          colors = found;
          look();
        });
      }
    }
    send(isPlaying && Boolean(track) && mayReach("lights"));
  };
  look();
  sendAgain = look;
  const stops = [usePlayerStore.subscribe(look), subscribeSimulations(look), followHands()];
  return () => {
    for (const stop of stops) stop();
    sendAgain = null;
  };
}
