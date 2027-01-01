/** Visualizers to start from. */
import type { BuiltInEffect, EngineOptions } from "@/lib/visualizer/engine";
import { type CustomLayerType, type CustomVisualizerLayer, type CustomVisualizerPreset, LAYER_KINDS, type Reaction, REACTION_SOURCES, type ReactionSource, type ReactionTarget } from "@/lib/visualizer/layers";
import type { Spectrum } from "@/lib/visualizer/painter";

/** What everyone starts with. */
export const DEFAULT_CUSTOM_VISUALIZERS: CustomVisualizerPreset[] = [
  {
    id: "cyber-horizon",
    name: "Cyber Horizon",
    author: "Glint",
    backgroundFade: 0.78,
    blendMode: "lighter",
    useAlbumColors: false,
    palette: ["#ff2e93", "#00f0ff", "#a855f7"],
    layers: [
      {
        id: "l-grid",
        type: "grid",
        enabled: true,
        bandRange: "bass",
        scale: 1.0,
        speed: 1.1,
        opacity: 0.75,
        density: 18,
        offsetY: 0.08,
        colorIndex: 0,
        mirror: false,
      },
      {
        id: "l-radial",
        type: "radial",
        enabled: true,
        bandRange: "all",
        scale: 0.85,
        speed: 0.9,
        opacity: 0.85,
        density: 40,
        offsetY: -0.1,
        colorIndex: 1,
        mirror: true,
      },
      {
        id: "l-stars",
        type: "starfield",
        enabled: true,
        bandRange: "treble",
        scale: 1.0,
        speed: 1.2,
        opacity: 0.65,
        density: 44,
        offsetY: -0.15,
        colorIndex: 2,
        mirror: false,
      },
    ],
  },
  {
    id: "bass-pulse",
    name: "Bass Pulse",
    author: "Glint",
    backgroundFade: 0.65,
    blendMode: "screen",
    useAlbumColors: true,
    palette: ["#1db954", "#0ea5e9", "#f43f5e"],
    layers: [
      {
        id: "l-orb",
        type: "orb",
        enabled: true,
        bandRange: "bass",
        scale: 1.1,
        speed: 1.0,
        opacity: 0.8,
        density: 28,
        offsetY: 0,
        colorIndex: 0,
        mirror: false,
      },
      {
        id: "l-rings",
        type: "rings",
        enabled: true,
        bandRange: "bass",
        scale: 1.15,
        speed: 1.1,
        opacity: 0.7,
        density: 16,
        offsetY: 0,
        colorIndex: 1,
        mirror: false,
      },
      {
        id: "l-bars",
        type: "bars",
        enabled: true,
        bandRange: "mid",
        scale: 0.8,
        speed: 1.0,
        opacity: 0.65,
        density: 32,
        offsetY: 0.25,
        colorIndex: 2,
        mirror: true,
      },
    ],
  },
];

let made = 0;
export const newId = (kind: string) => `${kind}-${Date.now()}-${made++}`;

export function newLayer(patch: Partial<CustomVisualizerLayer> = {}): CustomVisualizerLayer {
  return {
    type: "radial", enabled: true, bandRange: "all", scale: 1, speed: 1, opacity: 0.8, density: 28, offsetY: 0, colorIndex: 0, mirror: false,
    ...patch,
    id: newId("layer"),
  };
}

export type Draft = Omit<CustomVisualizerPreset, "id">;

const draft = (name: string, patch: Partial<Draft>, layers: Partial<CustomVisualizerLayer>[]): (() => Draft) => () => ({
  name,
  backgroundFade: 0.8,
  blendMode: "lighter",
  useAlbumColors: true,
  palette: ["#1db954", "#8b5cf6", "#0ea5e9"],
  ...patch,
  layers: layers.map(newLayer),
});

export const TEMPLATES: { name: string; desc: string; make: () => Draft }[] = [
  { name: "Blank", desc: "One layer to build on", make: draft("My visualizer", {}, [{ type: "orb", bandRange: "bass" }]) },
  {
    name: "Hyper Tunnel", desc: "Hexagons rush past while the trails turn",
    make: draft("Hyper Tunnel", { backgroundFade: 0.3, zoom: 0.35, twist: 0.25, bloom: 0.5 }, [
      { type: "tunnel", density: 30, sides: 6, spin: 8, opacity: 0.85 },
      { type: "starfield", bandRange: "treble", density: 40, opacity: 0.6, colorIndex: 2 },
      { type: "shape", bandRange: "bass", sides: 6, density: 8, size: 0.55, colorIndex: 1, reactions: [{ source: "beat", target: "size", amount: 0.35 }] },
    ]),
  },
  {
    name: "Kaleidoscope", desc: "One line, folded into a flower",
    make: draft("Kaleidoscope", { backgroundFade: 0.4, zoom: 0.3, twist: -0.2, bloom: 0.2 }, [
      { type: "line", mirror: true, copies: 5, density: 12, scale: 1.8, opacity: 0.45, spin: 6, smoothing: 0.5, thickness: 0.7, reactions: [{ source: "time", target: "hue", amount: 0.4, rate: 0.05 }] },
      { type: "particles", density: 26, opacity: 0.45, colorIndex: 1 },
    ]),
  },
  {
    name: "Lava Lamp", desc: "Slow, soft blobs for quiet evenings",
    make: draft("Lava Lamp", { backgroundFade: 1, blendMode: "screen", bloom: 0.3 }, [
      { type: "blobs", bandRange: "bass", density: 40, speed: 0.8, size: 1.15, smoothing: 0.85 },
      { type: "blobs", bandRange: "mid", density: 20, speed: 1.3, size: 0.8, smoothing: 0.8, colorIndex: 1, opacity: 0.6 },
    ]),
  },
  {
    name: "Light Wall", desc: "Dots light up from the middle, like a stage",
    make: draft("Light Wall", { backgroundFade: 1, bloom: 0.55 }, [
      { type: "dots", density: 48, scale: 1.2, smoothing: 0.35 },
      { type: "bars", style: "segmented", peaks: true, density: 40, mirror: true, scale: 0.7, opacity: 0.8 },
    ]),
  },
  {
    name: "Pulse Shapes", desc: "Neon triangles that jump on the beat",
    make: draft("Pulse Shapes", { backgroundFade: 0.35, bloom: 0.6 }, [
      { type: "shape", sides: 3, density: 32, spin: 14, reactions: [{ source: "beat", target: "size", amount: 0.3 }] },
      { type: "shape", sides: 3, density: 16, spin: -20, rotation: 180, size: 0.6, colorIndex: 1, reactions: [{ source: "bass", target: "turn", amount: 0.4 }] },
      { type: "rings", bandRange: "bass", density: 14, opacity: 0.4, colorIndex: 2 },
    ]),
  },
];

const TYPE_OF: Record<BuiltInEffect, CustomLayerType> = {
  spectrum: "bars", wave: "wave", rings: "rings", embers: "particles", radial: "radial", starfield: "starfield", matrix: "grid", orb: "orb",
};
const OWN_SPEED = new Set<BuiltInEffect>(["rings", "embers", "starfield", "matrix"]);

const within = (min: number, max: number, v: number) => Math.max(min, Math.min(max, v));

/** A built-in effect as a visualizer that can be taken apart. */
export function fromBuiltIn(effect: BuiltInEffect, name: string, options: EngineOptions, spectrum: Spectrum): Draft {
  return {
    ...draft(`My ${name}`, { backgroundFade: 1, blendMode: "source-over" }, [])(),
    layers: [
      newLayer({
        type: TYPE_OF[effect],
        scale: within(0.2, 2.5, options.intensity),
        // The others already follow the speed for all visualizers
        speed: OWN_SPEED.has(effect) ? within(0.2, 2.5, options.speed) : 1,
        density: effect === "spectrum" ? spectrum.count : Math.round(within(6, 64, options.density * 24)),
        opacity: within(0.1, 1, options.glow),
        ...(effect === "spectrum" && { style: spectrum.style, peaks: spectrum.peaks, mirror: spectrum.mirrored }),
      }),
    ],
  };
}

const RANDOM_REACTIONS: ReactionTarget[] = ["size", "turn", "hue", "y", "thickness", "height"];

/** Something new each time, kept to values that usually look good. `random` is like Math.random. */
export function surprise(random: () => number = Math.random): Draft {
  const pick = <T,>(from: readonly T[]) => from[Math.floor(random() * from.length)];
  const some = (min: number, max: number) => Math.round((min + random() * (max - min)) * 100) / 100;
  const maybe = (chance: number) => random() < chance;
  const left = Object.keys(LAYER_KINDS) as CustomLayerType[];
  const trails = maybe(0.6);
  const layers = Array.from({ length: 2 + Math.floor(random() * 2) }, (_, i) => {
    const type = left.splice(Math.floor(random() * left.length), 1)[0];
    const reactions: Reaction[] = maybe(0.65)
      ? [{ source: pick(Object.keys(REACTION_SOURCES) as ReactionSource[]), target: pick(RANDOM_REACTIONS), amount: some(0.15, 0.5) }]
      : [];
    return newLayer({
      type,
      bandRange: pick(["all", "all", "bass", "mid", "treble"] as const),
      scale: some(0.7, 1.4),
      speed: some(0.6, 1.5),
      opacity: some(i ? 0.4 : 0.65, i ? 0.7 : 0.9),
      density: Math.round(some(14, 46)),
      colorIndex: (i % 3) as 0 | 1 | 2,
      mirror: maybe(0.6),
      size: some(0.7, 1.2),
      ...(LAYER_KINDS[type].sides && { sides: Math.round(some(3, 8)) }),
      ...(type === "bars" && { style: pick(["bars", "segmented", "mirror", "dots", "wave"] as const), peaks: maybe(0.5) }),
      ...(["line", "shape", "radial"].includes(type) && maybe(0.5) && { copies: 2 + Math.floor(random() * 4), spin: some(-15, 15) }),
      ...(reactions.length && { reactions }),
    });
  });
  const names = [["Neon", "Velvet", "Electric", "Lunar", "Golden", "Midnight", "Liquid", "Solar"], ["Drift", "Bloom", "Signal", "Mirage", "Echo", "Current", "Prism", "Tide"]];
  return {
    ...draft(`${pick(names[0])} ${pick(names[1])}`, {}, [])(),
    backgroundFade: trails ? some(0.15, 0.5) : 1,
    ...(trails && { zoom: some(-0.25, 0.4), twist: some(-0.3, 0.3) }),
    bloom: some(0.15, 0.6),
    layers,
  };
}
