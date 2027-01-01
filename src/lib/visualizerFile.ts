import {
  type BarStyle, type ColorStyle, type CustomBandRange, type CustomVisualizerLayer, type CustomVisualizerPreset, LAYER_KINDS, LAYER_LIMITS, LAYER_USUAL,
  type LayerBlend, MAX_LAYERS, MAX_REACTIONS, PRESET_LIMITS, RATE_LIMITS, type Reaction, REACTION_SOURCES, REACTION_TARGETS, USUAL_RATE,
} from "@/lib/visualizer/layers";

const RANGES = new Set<CustomBandRange>(["all", "bass", "mid", "treble", "custom"]);
const STYLES = new Set<BarStyle>(["plain", "bars", "segmented", "mirror", "dots", "wave"]);
const COLOR_STYLES = new Set<ColorStyle>(["mix", "single", "rainbow"]);
const BLENDS = new Set<LayerBlend>(["source-over", "lighter", "screen", "cut"]);
const WHOLE = new Set(["copies", "sides", "bandFrom", "bandTo"]);
const MAX_ID = 80;

const between = (min: number, max: number, value: unknown, usual: number) => Math.max(min, Math.min(max, Number(value) || usual));
const readId = (id: unknown) => (typeof id === "string" ? id.trim().slice(0, MAX_ID) : "");

const known = (names: object, value: unknown): value is string => typeof value === "string" && Object.prototype.hasOwnProperty.call(names, value);
const isHex = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);
/** A number in its range, or nothing when it's missing or the same as when it's missing. */
const optional = (value: unknown, [min, max]: readonly [number, number], usual: number, whole = false) => {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const read = Math.max(min, Math.min(max, whole ? Math.round(value) : value));
  return read === usual ? undefined : read;
};

function readReactions(value: unknown): Reaction[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_REACTIONS).flatMap((r): Reaction[] => {
    if (!known(REACTION_SOURCES, r?.source) || !known(REACTION_TARGETS, r?.target)) return [];
    const { source, target } = r as Reaction;
    const rate = source === "time" ? optional(r.rate, RATE_LIMITS, USUAL_RATE) : undefined;
    return [{ source, target, amount: optional(r.amount, [-1, 1], 0) ?? 0, ...(rate !== undefined && { rate }) }];
  });
}

/** The parts older visualizers don't have. What's left out stays short in links, and works as before. */
function readOptional(l: CustomVisualizerLayer): Partial<CustomVisualizerLayer> {
  const read: Record<string, unknown> = {};
  for (const key of Object.keys(LAYER_LIMITS) as (keyof typeof LAYER_LIMITS)[]) {
    read[key] = optional(l?.[key], LAYER_LIMITS[key], LAYER_USUAL[key], WHOLE.has(key));
  }
  if (STYLES.has(l?.style as BarStyle) && l.style !== LAYER_USUAL.style) read.style = l.style;
  if (l?.peaks === true) read.peaks = true;
  if (COLOR_STYLES.has(l?.colorStyle as ColorStyle) && l.colorStyle !== LAYER_USUAL.colorStyle) read.colorStyle = l.colorStyle;
  if (isHex(l?.color)) read.color = l.color;
  if (BLENDS.has(l?.blend as LayerBlend)) read.blend = l.blend;
  const reactions = readReactions(l?.reactions);
  if (reactions.length) read.reactions = reactions;
  return Object.fromEntries(Object.entries(read).filter(([, v]) => v !== undefined));
}

/** Reads a shared visualizer. Numbers stay in the range the sliders have, and only known values get through. Null when it isn't one. */
export function readVisualizer(value: unknown): CustomVisualizerPreset | null {
  const parsed = value as Partial<CustomVisualizerPreset> | null;
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.layers) || parsed.layers.length === 0) return null;
  const layers: CustomVisualizerLayer[] = parsed.layers.slice(0, MAX_LAYERS).map((l, idx) => ({
    id: readId(l?.id) || `layer-${Date.now()}-${idx}`,
    type: known(LAYER_KINDS, l?.type) ? l.type : "bars",
    enabled: typeof l?.enabled === "boolean" ? l.enabled : true,
    bandRange: RANGES.has(l?.bandRange) ? l.bandRange : "all",
    scale: between(0.2, 2.5, l?.scale, 1),
    speed: between(0.2, 2.5, l?.speed, 1),
    opacity: between(0.1, 1, l?.opacity, 0.75),
    density: Math.round(between(6, 64, l?.density, 24)),
    offsetY: between(-0.4, 0.4, l?.offsetY, 0),
    colorIndex: ([0, 1, 2].includes(Number(l?.colorIndex)) ? Number(l.colorIndex) : 0) as 0 | 1 | 2,
    mirror: Boolean(l?.mirror),
    ...readOptional(l),
  }));
  const { palette } = parsed;
  const zoom = optional(parsed.zoom, PRESET_LIMITS.zoom, 0);
  const twist = optional(parsed.twist, PRESET_LIMITS.twist, 0);
  const bloom = optional(parsed.bloom, PRESET_LIMITS.bloom, 0);
  return {
    id: readId(parsed.id) || `custom-${Date.now()}`,
    name: (typeof parsed.name === "string" && parsed.name.trim().slice(0, 40)) || "Imported Visualizer",
    author: typeof parsed.author === "string" ? parsed.author.slice(0, 32) : undefined,
    backgroundFade: between(0.05, 1, parsed.backgroundFade, 0.8),
    blendMode: parsed.blendMode === "lighter" || parsed.blendMode === "screen" ? parsed.blendMode : "source-over",
    useAlbumColors: typeof parsed.useAlbumColors === "boolean" ? parsed.useAlbumColors : true,
    palette:
      Array.isArray(palette) && palette.length === 3 && palette.every(isHex)
        ? [palette[0], palette[1], palette[2]]
        : ["#1db954", "#8b5cf6", "#0ea5e9"],
    layers,
    ...(zoom !== undefined && { zoom }),
    ...(twist !== undefined && { twist }),
    ...(bloom !== undefined && { bloom }),
  };
}
