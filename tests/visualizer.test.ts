import { expect, test } from "bun:test";
import { importedVisualizer, lookFile, lookPrefs, parseLook } from "../src/lib/looks";
import { createVisualizerEngine, type Frame, layerBands, reactionSums } from "../src/lib/visualizer/engine";
import { type CustomLayerType, type CustomVisualizerPreset, LAYER_KINDS, needsLayerEngine, RATE_LIMITS, rateToSlider, sliderToRate, SWING_SLIDER, USUAL_RATE } from "../src/lib/visualizer/layers";
import { DEFAULT_CUSTOM_VISUALIZERS, fromBuiltIn, newLayer, surprise, TEMPLATES } from "../src/lib/visualizer/templates";
import { readVisualizer } from "../src/lib/visualizerFile";

const COLOR = /^#[0-9a-f]{6}$|^rgba\((\d+, ?){3}[\d.]+\)$/i;

/** A canvas that draws nothing, but complains about whatever a real one would refuse or silently drop. */
function fakeCanvas(calls: string[], width = 320, height = 180): HTMLCanvasElement {
  let saved = 0;
  const color = (value: unknown) => {
    if (typeof value === "string" && !COLOR.test(value)) throw new Error(`bad color ${value}`);
  };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_, name: string) => (...args: unknown[]) => {
      for (const arg of args) if (typeof arg === "number" && !Number.isFinite(arg)) throw new Error(`${name}(${args})`);
      if (name === "arc" && (args[2] as number) < 0) throw new Error(`negative radius ${args[2]}`);
      if (name === "createRadialGradient" && ((args[2] as number) < 0 || (args[5] as number) < 0)) throw new Error(`negative radius ${args}`);
      if (name === "save") saved++;
      if (name === "restore" && --saved < 0) throw new Error("restored too often");
      calls.push(name);
      if (name.startsWith("create")) {
        return { addColorStop: (at: number, value: string) => { if (!(at >= 0 && at <= 1)) throw new Error(`stop ${at}`); color(value); } };
      }
    },
    set: (_, name: string, value) => {
      if (name === "fillStyle" || name === "strokeStyle") color(value);
      if (typeof value === "number" && !Number.isFinite(value)) throw new Error(`${name} = ${value}`);
      calls.push(`${name}=${value}`);
      return true;
    },
  });
  return { width, height, getContext: () => ctx, get saved() { return saved; } } as unknown as HTMLCanvasElement;
}

const frame = (show: Frame["show"], now: number, level = 0.6): Frame => ({
  now, show, playing: true, phase: (now % 500) / 500,
  options: { speed: 1, intensity: 1, density: 1, glow: 1, lineWidth: 2.5 },
  spectrum: { style: "bars", count: 32, mirrored: true, peaks: true },
  levels: { bands: Array.from({ length: 16 }, (_, i) => Math.abs(Math.sin(now + i)) * level), bass: level, energy: level },
  colors: [[255, 0, 0], [0, 255, 0], [0, 0, 255]],
});

function play(show: Frame["show"], frames = 12, level?: number) {
  const calls: string[] = [];
  const canvas = fakeCanvas(calls);
  const engine = createVisualizerEngine(canvas, () => fakeCanvas(calls, 1, 1))!;
  for (let i = 1; i <= frames; i++) engine.draw(frame(show, i * 90, level));
  expect((canvas as unknown as { saved: number }).saved).toBe(0);
  return calls;
}

const preset = (patch: Partial<CustomVisualizerPreset> = {}): CustomVisualizerPreset => ({ id: "x", ...TEMPLATES[0].make(), ...patch });

test("every effect, kind of layer and template draws, in silence too", () => {
  for (const effect of ["spectrum", "wave", "rings", "embers", "radial", "starfield", "matrix", "orb"] as const) {
    expect(play(effect).length).toBeGreaterThan(12);
    play({ id: "x", ...fromBuiltIn(effect, "Copy", frame(effect, 1).options, frame(effect, 1).spectrum) }, 4);
  }
  for (const type of Object.keys(LAYER_KINDS) as CustomLayerType[]) {
    for (const level of [0, 1]) expect(play(preset({ layers: [newLayer({ type })] }), 12, level).filter((c) => /^(fill|stroke)$/.test(c)).length).toBeGreaterThan(0);
  }
  for (const { make } of TEMPLATES) play({ id: "x", ...make() });
});

test("any visualizer that can be imported can be drawn", () => {
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const odd = [0, -1, 1, 5, 1e9, -1e9, NaN, Infinity, null, "x", "bass", "time", "size", "cut", "wave", "custom", "rainbow", "#ff0000", true, [], {}];
  const keys = Object.keys({ ...newLayer(), offsetX: 0, size: 0, rotation: 0, spin: 0, thickness: 0, copies: 0, sides: 0, style: 0, peaks: 0, bandFrom: 0, bandTo: 0, sensitivity: 0, smoothing: 0, gate: 0, colorStyle: 0, color: 0, blend: 0, reactions: 0 });
  const pick = <T,>(from: T[]) => from[Math.floor(random() * from.length)];
  for (let round = 0; round < 250; round++) {
    const made = surprise(random) as unknown as Record<string, unknown> & { layers: Record<string, unknown>[] };
    for (const layer of made.layers) for (let i = 0; i < 6; i++) layer[pick(keys)] = pick(odd);
    made.layers[0].reactions = [{ source: pick(["time", "beat", "bass"]), target: pick(["size", "opacity", "height", "thickness"]), amount: pick(odd), rate: pick(odd) }, pick(odd)];
    made[pick(["zoom", "twist", "bloom", "backgroundFade", "palette"])] = pick(odd);
    const read = readVisualizer(JSON.parse(JSON.stringify(made)))!;
    play(read, 3, random());
    // Reading it again changes nothing
    expect(readVisualizer(JSON.parse(JSON.stringify(read)))).toEqual(read);
  }
});

test("older visualizers are read exactly as before", () => {
  for (const old of DEFAULT_CUSTOM_VISUALIZERS) {
    expect(readVisualizer(JSON.parse(JSON.stringify(old)))).toEqual(old);
    expect(needsLayerEngine(old)).toBe(false);
  }
});

test("a look only asks for a newer Glint when it has to", () => {
  const settings = { ...parseLook('{"app":"glint","type":"look","version":1,"name":"x","settings":{}}').settings, backgroundEffect: "custom" as const };
  const version = (visualizer: CustomVisualizerPreset) => JSON.parse(lookFile({ name: "x", settings, visualizer })).version;
  expect(version(DEFAULT_CUSTOM_VISUALIZERS[0])).toBe(1);
  for (const { name, make } of TEMPLATES) {
    const visualizer = readVisualizer({ id: "x", ...make() })!;
    expect(version(visualizer)).toBe(name === "Blank" ? 1 : 2);
    // Nothing is lost on the way through a link or file
    const { layers, zoom, twist, bloom } = parseLook(lookFile({ name: "x", settings, visualizer })).visualizer!;
    const plain = (l: object) => ({ ...l, id: "" });
    expect({ zoom, twist, bloom, layers: layers.map(plain) }).toEqual({ zoom: visualizer.zoom, twist: visualizer.twist, bloom: visualizer.bloom, layers: visualizer.layers.map(plain) });
  }
});

test("visualizers that differ only in bloom are kept apart", () => {
  const settings = parseLook('{"app":"glint","type":"look","version":1,"name":"x","settings":{}}').settings;
  const mine = readVisualizer(preset())!;
  expect(lookPrefs({ name: "x", settings, visualizer: { ...mine, bloom: 0.5 } }, { customVisualizers: [mine] }, "new").customVisualizers).toHaveLength(2);
});

test("a layer hears only its part of the sound", () => {
  const bands = Array.from({ length: 16 }, (_, i) => (i < 5 ? 0.8 : 0));
  expect(layerBands(bands, newLayer({ bandRange: "bass" })).every((v) => Math.abs(v - 0.8) < 1e-9)).toBe(true);
  expect(Math.max(...layerBands(bands, newLayer({ bandRange: "treble" })))).toBe(0);
  expect(layerBands(bands, newLayer({ bandRange: "custom", bandFrom: 3, bandTo: 2 }))[0]).toBeCloseTo(0.8);
  expect(Math.max(...layerBands(bands, newLayer({ gate: 0.8 })))).toBeCloseTo(0);
  expect(layerBands(bands, newLayer({ sensitivity: 2 }))[0]).toBe(1);
});

test("reactions add up, and opacity never goes above what's set", () => {
  const sources = { bass: 1, mid: 0, treble: 0, energy: 0.5, beat: 1 };
  const layer = newLayer({ reactions: [{ source: "bass", target: "size", amount: 0.5 }, { source: "energy", target: "size", amount: -0.4 }, { source: "mid", target: "opacity", amount: 1 }, { source: "time", target: "turn", amount: 1 }] });
  const sums = reactionSums(layer, sources, 0);
  expect(sums.size).toBeCloseTo(0.3);
  expect(sums.opacity).toBe(-1);
  expect(sums.turn).toBeCloseTo(0.5);
  expect(reactionSums(layer, { ...sources, mid: 1 }, 0).opacity).toBeCloseTo(0);
});

test("two layers of the same kind keep their own rings", () => {
  const rings = (count: number) => play(preset({ layers: Array.from({ length: count }, () => newLayer({ type: "rings" })) }), 40).filter((c) => c === "stroke").length;
  expect(rings(2)).toBeGreaterThan(rings(1) * 1.7);
});

test("importing never replaces a visualizer that was changed", () => {
  const mine = readVisualizer(preset())!;
  const theirs = { ...mine, name: "Theirs" };
  expect(importedVisualizer([mine], theirs, "new")).toEqual({ ...theirs, id: "new" });
  expect(importedVisualizer([mine], { ...mine, id: "other" }, "new")).toBe(mine);
  expect(importedVisualizer([], theirs, "new")).toBe(theirs);
});

test("only another visualizer fades in, not a new name", () => {
  // The last picture is kept on a canvas of its own to fade from
  const canvases = (change: (before: CustomVisualizerPreset) => CustomVisualizerPreset) => {
    let made = 0;
    const engine = createVisualizerEngine(fakeCanvas([]), () => (made++, fakeCanvas([], 1, 1)))!;
    const before = preset({ bloom: 0, backgroundFade: 1 });
    engine.draw(frame(before, 90));
    const first = made;
    engine.draw(frame(change(before), 180));
    return made - first;
  };
  expect(canvases((v) => ({ ...v, name: "Renamed" }))).toBe(0);
  expect(canvases((v) => ({ ...v, layers: [...v.layers, newLayer()] }))).toBe(0);
  expect(canvases((v) => ({ ...v, id: "y" }))).toBeGreaterThan(0);
  // A new surprise takes the place of the last one
  expect(canvases((v) => ({ ...v, layers: [newLayer()] }))).toBeGreaterThan(0);
});

test("the swing slider reaches both ends and gives the same time back", () => {
  expect(sliderToRate(SWING_SLIDER.min)).toBe(RATE_LIMITS[1]);
  expect(sliderToRate(SWING_SLIDER.max)).toBe(RATE_LIMITS[0]);
  for (const rate of [...RATE_LIMITS, USUAL_RATE, 0.1, 0.7]) expect(sliderToRate(rateToSlider(rate))).toBeCloseTo(rate, 3);
  // The longest swing isn't one step away from half as long
  expect(1 / sliderToRate(SWING_SLIDER.max - SWING_SLIDER.step)).toBeGreaterThan(19);
});
