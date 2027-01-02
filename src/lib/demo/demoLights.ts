/** Made-up lights for the web demo. */
import type { FoundLight, LightDevice, LightKind, LightMode, LightPart, Lights } from "@/lib/lights/lights";

const part = (name: string, leds: number, note: LightPart["note"] = ""): LightPart => ({ id: name.toLowerCase().replace(/\W+/g, "-"), name, leds, note });

const SAMPLES: Record<LightKind, { name: string; address: string; parts: LightPart[] }> = {
  openrgb: { name: "Gaming PC", address: "127.0.0.1:6742", parts: [part("RAM", 20), part("CPU cooler", 16), part("Motherboard", 8), part("RGB header 2", 0, "no-size")] },
  hass: { name: "Home Assistant", address: "http://homeassistant.local:8123", parts: [part("Floor lamp", 1), part("Shelf", 1), part("Hallway", 1, "warmth")] },
  wled: { name: "Desk strip", address: "wled-desk.local", parts: [part("Strip", 60)] },
  hue: { name: "Hue Bridge", address: "192.168.1.30", parts: [part("Bookshelf", 1), part("Ceiling", 1), part("Window", 1)] },
  dirigera: { name: "DIRIGERA", address: "192.168.1.31", parts: [part("Bedside", 1), part("Kitchen", 1, "warmth")] },
  lifx: { name: "LIFX Beam", address: "192.168.1.32", parts: [part("Beam", 24)] },
  govee: { name: "Govee floor lamp", address: "192.168.1.33", parts: [part("Lamp", 1)] },
};

const HUBS = new Set<LightKind>(["hass", "hue", "dirigera"]);
let added = 0;

export function demoDevice(kind: LightKind): LightDevice {
  const { name, address, parts } = SAMPLES[kind];
  const used = HUBS.has(kind) ? parts.map((p) => p.id) : null;
  return { id: `demo-${kind}-${added++}`, kind, name, address, on: true, brightness: 1, mode: null, parts, used, status: { state: "on", message: null } };
}

export const DEMO_FOUND: FoundLight[] = (["govee", "lifx", "hue"] as const).map((kind) => ({ kind, name: SAMPLES[kind].name, address: SAMPLES[kind].address }));

export const demoLights = (): Lights => ({
  enabled: true, mode: "beat", idle: "normal", brightness: 0.8, hears: true, devices: (["openrgb", "wled", "hass"] as const).map(demoDevice),
});

type Color = [number, number, number];
const LEDS = 24;

/** One step of the preview. It eases toward the next colors, so nothing flashes. */
export function nextPreview(before: Color[], { colors, bands, mode, brightness, seconds }: { colors: Color[]; bands: number[]; mode: LightMode; brightness: number; seconds: number }): Color[] {
  const bass = (bands[0] + bands[1] + bands[2]) / 3 || 0;
  const speed = mode === "calm" ? 0.05 : 0.22;
  return Array.from({ length: LEDS }, (_, i) => {
    const at = ((i / LEDS) * 2 + seconds * 0.12) % colors.length;
    const [from, to, mix] = [colors[Math.floor(at)], colors[(Math.floor(at) + 1) % colors.length], at % 1];
    const level = mode === "calm" ? 0.8 : mode === "beat" ? 0.5 + bass * 0.5 : 0.12 + (bands[Math.floor((i / LEDS) * bands.length)] ?? 0) * 0.88;
    return from.map((c, k) => {
      const goal = (c + (to[k] - c) * mix) * level * brightness;
      const was = before[i]?.[k] ?? 0;
      return Math.round(was + (goal - was) * speed + Math.sign(goal - was) * 0.49);
    }) as Color;
  });
}
