/** What a visualizer is made of. New parts of a layer are optional and mean "as before" when missing, so older visualizers keep their look. */

export type BarStyle = "plain" | "bars" | "segmented" | "mirror" | "dots" | "wave";
export type BlendMode = "source-over" | "lighter" | "screen";
/** "cut" erases what the layers below drew. */
export type LayerBlend = BlendMode | "cut";
export type ColorStyle = "mix" | "single" | "rainbow";

export type CustomLayerType =
  | "bars"
  | "wave"
  | "radial"
  | "rings"
  | "particles"
  | "starfield"
  | "grid"
  | "orb"
  | "line"
  | "dots"
  | "tunnel"
  | "shape"
  | "blobs";

export type CustomBandRange = "all" | "bass" | "mid" | "treble" | "custom";

export type ReactionSource = "bass" | "mid" | "treble" | "energy" | "beat" | "time";
export type ReactionTarget = "size" | "height" | "opacity" | "turn" | "x" | "y" | "hue" | "thickness";

/** Something in the music that changes something about a layer. */
export interface Reaction {
  source: ReactionSource;
  target: ReactionTarget;
  /** From -1 to 1. Below 0 it works the other way around. */
  amount: number;
  /** Swings per second, for "time". */
  rate?: number;
}

export interface CustomVisualizerLayer {
  id: string;
  type: CustomLayerType;
  enabled: boolean;
  bandRange: CustomBandRange;
  /** How far it moves with the music. */
  scale: number;
  speed: number;
  opacity: number;
  density: number;
  offsetY: number;
  colorIndex: 0 | 1 | 2;
  mirror: boolean;

  offsetX?: number;
  size?: number;
  /** In degrees. */
  rotation?: number;
  /** Degrees per second. */
  spin?: number;
  thickness?: number;
  /** Drawn this many times around the center. */
  copies?: number;
  sides?: number;
  style?: BarStyle;
  /** Bars leave a mark at their highest point. */
  peaks?: boolean;
  /** First and last of the 16 bands, for the "custom" range. */
  bandFrom?: number;
  bandTo?: number;
  sensitivity?: number;
  smoothing?: number;
  /** Quieter sounds than this don't move it. */
  gate?: number;
  colorStyle?: ColorStyle;
  /** Instead of one of the three colors. */
  color?: string;
  blend?: LayerBlend;
  reactions?: Reaction[];
}

export interface CustomVisualizerPreset {
  id: string;
  name: string;
  author?: string;
  backgroundFade: number;
  blendMode: BlendMode;
  useAlbumColors: boolean;
  palette: [string, string, string];
  layers: CustomVisualizerLayer[];
  /** Trails drift outward above 0 and inward below. */
  zoom?: number;
  /** Trails turn. */
  twist?: number;
  bloom?: number;
}

export const MAX_LAYERS = 8;
export const MAX_REACTIONS = 4;
export const BAND_COUNT = 16;

/** The optional parts when they're missing. */
export const LAYER_USUAL = {
  offsetX: 0,
  size: 1,
  rotation: 0,
  spin: 0,
  thickness: 1,
  copies: 1,
  sides: 6,
  style: "plain",
  peaks: false,
  bandFrom: 0,
  bandTo: BAND_COUNT - 1,
  sensitivity: 1,
  smoothing: 0,
  gate: 0,
  colorStyle: "mix",
} as const satisfies Partial<CustomVisualizerLayer>;

/** How far each number can go. The sliders and the check of shared files both use this. */
export const LAYER_LIMITS = {
  offsetX: [-0.5, 0.5],
  size: [0.2, 3],
  rotation: [-180, 180],
  spin: [-90, 90],
  thickness: [0.3, 4],
  copies: [1, 8],
  sides: [3, 12],
  bandFrom: [0, BAND_COUNT - 1],
  bandTo: [0, BAND_COUNT - 1],
  sensitivity: [0, 2.5],
  smoothing: [0, 0.95],
  gate: [0, 0.8],
} as const;

export const PRESET_LIMITS = { zoom: [-1, 1], twist: [-1, 1], bloom: [0, 1] } as const;
/** Slow enough that nothing flashes quickly. */
export const RATE_LIMITS = [0.05, 2] as const;
export const USUAL_RATE = 0.25;

/** The slider for how long a swing takes. Each step makes it longer by the same part, or most of the slider would be very short swings. */
export const SWING_SLIDER = { min: Math.log2(1 / RATE_LIMITS[1]), max: Math.log2(1 / RATE_LIMITS[0]), step: 0.05 };
export const rateToSlider = (rate: number) => Math.log2(1 / rate);
export const sliderToRate = (at: number) => Math.max(RATE_LIMITS[0], Math.min(RATE_LIMITS[1], Number((2 ** -at).toFixed(4))));

interface LayerKind {
  label: string;
  desc: string;
  /** What the density slider changes, if it does anything. */
  density: string;
  /** Has lines whose thickness can change. */
  lines: boolean;
  mirror?: boolean;
  sides?: boolean;
}

export const LAYER_KINDS: Record<CustomLayerType, LayerKind> = {
  bars: { label: "Bars", desc: "A bar for each part of the sound", density: "Bars", lines: false, mirror: true },
  line: { label: "Line", desc: "One smooth line through the sound", density: "Points", lines: true, mirror: true },
  wave: { label: "Wave", desc: "Filled ribbons that roll", density: "Ribbons", lines: true },
  radial: { label: "Radial", desc: "Rays around a circle", density: "Rays", lines: true },
  rings: { label: "Rings", desc: "A ring grows on each hit", density: "Rings", lines: true },
  shape: { label: "Shape", desc: "Glowing outlines with the sides you choose", density: "Outlines", lines: true, sides: true },
  tunnel: { label: "Tunnel", desc: "Outlines that fly past you", density: "Outlines", lines: true, sides: true },
  dots: { label: "Dot wall", desc: "A wall of lights that ripples", density: "Dots", lines: false },
  blobs: { label: "Lava", desc: "Soft blobs that drift and swell", density: "Blobs", lines: false },
  particles: { label: "Particles", desc: "Sparks that float up", density: "Sparks", lines: false },
  starfield: { label: "Starfield", desc: "Stars that rush past", density: "Stars", lines: true },
  grid: { label: "Neon Grid", desc: "A glowing floor and horizon", density: "Lines", lines: true },
  orb: { label: "Plasma Orb", desc: "A liquid ball", density: "Detail", lines: true },
};

export const REACTION_SOURCES: Record<ReactionSource, string> = {
  bass: "Bass",
  mid: "Mids",
  treble: "Treble",
  energy: "Loudness",
  beat: "Each beat",
  time: "Slow swing",
};

export const REACTION_TARGETS: Record<ReactionTarget, string> = {
  size: "Size",
  height: "Movement",
  opacity: "Opacity",
  turn: "Rotation",
  x: "Left and right",
  y: "Up and down",
  hue: "Color",
  thickness: "Line thickness",
};

const FIRST_TYPES = new Set<CustomLayerType>(["bars", "wave", "radial", "rings", "particles", "starfield", "grid", "orb"]);

/** Whether older versions of Glint would draw this wrong. */
export function needsLayerEngine({ layers, zoom, twist, bloom }: CustomVisualizerPreset): boolean {
  if (zoom || twist || bloom) return true;
  return layers.some(
    (l) => !FIRST_TYPES.has(l.type) || l.bandRange === "custom" || Boolean(l.color || l.blend || l.reactions?.length) ||
      Object.entries(LAYER_USUAL).some(([key, usual]) => (l[key as keyof typeof LAYER_USUAL] ?? usual) !== usual)
  );
}
