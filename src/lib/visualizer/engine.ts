/** Draws the visualizers. It knows nothing about React or where the sound comes from: each frame gets everything it needs. */
import type { Levels } from "@/lib/audio/beat";
import { averageEnergy, type Colors, hexToRgb, hslToRgb, turnHue } from "@/lib/visualizer/color";
import { BAND_COUNT, type CustomVisualizerLayer, type CustomVisualizerPreset, LAYER_USUAL, type ReactionSource, type ReactionTarget, USUAL_RATE } from "@/lib/visualizer/layers";
import { createPainter, type Painter, type Scene, type Spectrum } from "@/lib/visualizer/painter";

export type BuiltInEffect = "spectrum" | "wave" | "rings" | "embers" | "radial" | "starfield" | "matrix" | "orb";

export interface EngineOptions {
  speed: number;
  intensity: number;
  density: number;
  glow: number;
  lineWidth: number;
}

export interface Frame {
  /** In milliseconds. */
  now: number;
  /** A built-in effect, or a visualizer made of layers. */
  show: BuiltInEffect | CustomVisualizerPreset;
  options: EngineOptions;
  spectrum: Spectrum;
  levels: Levels;
  colors: Colors;
  playing: boolean;
  /** How far it is from one beat (0) to the next (1), or null when there's no beat to follow. */
  phase: number | null;
  /** Leaves out what slow devices can't keep up with. */
  light?: boolean;
  /** Skips crossfades and palette lerping when the user prefers reduced motion. */
  reducedMotion?: boolean;
}

/** Trails that stay this briefly aren't seen, so everything is cleared instead. */
const NO_TRAILS = 0.98;
const BLOOM_SIZES = [4, 8, 16];
/** Browsers draw canvases with fewer than 256 x 257 pixels without the graphics card. */
const SMALLEST_ON_GPU = 260;
/** Crossfade duration (seconds) when switching between visualizers. */
const CROSSFADE_DURATION = 0.42;

interface LayerState {
  painter: Painter;
  bands: number[];
  /** How far it has spun, in degrees. */
  spun: number;
}

const newCanvas = () => document.createElement("canvas");

/** The part of the sound a layer listens to, spread over all 16 bands. */
export function layerBands(bands: number[], layer: CustomVisualizerLayer): number[] {
  const { bandRange, bandFrom = LAYER_USUAL.bandFrom, bandTo = LAYER_USUAL.bandTo, sensitivity = LAYER_USUAL.sensitivity, gate = LAYER_USUAL.gate } = layer;
  const [from, to] =
    bandRange === "bass" ? [0, 4] : bandRange === "mid" ? [5, 10] : bandRange === "treble" ? [11, 15] : bandRange === "custom" ? [Math.min(bandFrom, bandTo), Math.max(bandFrom, bandTo)] : [0, BAND_COUNT - 1];
  return Array.from({ length: BAND_COUNT }, (_, i) => {
    const at = from + (i / (BAND_COUNT - 1)) * (to - from);
    const low = Math.floor(at);
    const level = (bands[low] ?? 0) * (1 - at + low) + (bands[Math.min(to, low + 1)] ?? 0) * (at - low);
    return Math.min(1, Math.max(0, (level - gate) / (1 - gate)) * sensitivity);
  });
}

/** What the reactions of a layer add up to right now. */
export function reactionSums(layer: CustomVisualizerLayer, sources: Record<Exclude<ReactionSource, "time">, number>, time: number): Record<ReactionTarget, number> {
  const sums: Record<ReactionTarget, number> = { size: 0, height: 0, opacity: 0, turn: 0, x: 0, y: 0, hue: 0, thickness: 0 };
  for (const { source, target, amount, rate = USUAL_RATE } of layer.reactions ?? []) {
    const level = source === "time" ? 0.5 + 0.5 * Math.sin(time * rate * Math.PI * 2) : sources[source];
    // Opacity can only go down from what's set, so more of the sound brings it back instead
    sums[target] += target === "opacity" ? (amount > 0 ? -amount * (1 - level) : amount * level) : amount * level;
  }
  return sums;
}

/** Whether it's still the same visualizer, maybe with a new name or other settings. A surprise keeps the id, but none of the layers. */
function isSameShow(a: Frame["show"], b: Frame["show"]): boolean {
  if (typeof a === "string" || typeof b === "string") return a === b;
  if (a === b) return true;
  return a.id === b.id && a.layers.some((l) => b.layers.some((other) => other.id === l.id));
}

export function createVisualizerEngine(canvas: HTMLCanvasElement, makeCanvas: () => HTMLCanvasElement = newCanvas) {
  const screen = canvas.getContext("2d", { alpha: true });
  if (!screen) return null;

  const scene: Scene = { ctx: screen, step: 1, phase: null, onBeat: false, playing: false };
  const builtIn = createPainter(scene);
  let states = new Map<string, LayerState>();
  const extra = new Map<string, HTMLCanvasElement>();
  let time = 0;
  /** Doesn't follow the speed setting, so swings keep their rate. */
  let clock = 0;
  let last = 0;
  let kick = 0;
  let lastBass = 0;
  let activeShow: Frame["show"] | null = null;
  let crossfadeRemaining = 0;
  let hasDrawn = false;
  let shownPresetColors: Colors | null = null;

  /** A hidden canvas to draw on first. */
  const spare = (name: string, w: number, h: number) => {
    let found = extra.get(name);
    if (!found) extra.set(name, (found = makeCanvas()));
    if (found.width !== w || found.height !== h) [found.width, found.height] = [w, h];
    return { canvas: found, ctx: found.getContext("2d")! };
  };

  const drawBuiltIn = (effect: BuiltInEffect, f: Frame, w: number, h: number) => {
    const { bands, bass, energy } = f.levels;
    const { colors, options: o, now } = f;
    if (effect === "spectrum") builtIn.drawSpectrum(w, h, bands, bass, colors, o.intensity, o.glow, f.spectrum);
    else if (effect === "wave") builtIn.drawWave(w, h, bands, bass, energy, colors, time, o.intensity, o.density, o.glow, o.lineWidth);
    else if (effect === "rings") builtIn.drawRings(w, h, bass, energy, colors, now, o.speed, o.intensity, o.density, o.glow, o.lineWidth);
    else if (effect === "embers") builtIn.drawEmbers(w, h, bass, energy, colors, time, o.speed, o.intensity, o.density, o.glow);
    else if (effect === "radial") builtIn.drawRadial(w, h, bands, bass, colors, time, o.intensity, o.density, o.glow, o.lineWidth);
    else if (effect === "starfield") builtIn.drawStarfield(w, h, bass, energy, colors, o.speed, o.intensity, o.density, o.glow, o.lineWidth);
    else if (effect === "matrix") builtIn.drawNeonGrid(w, h, bands, bass, colors, time, o.speed, o.intensity, o.density, o.glow, o.lineWidth);
    else builtIn.drawPlasmaOrb(w, h, bands, bass, colors, time, o.intensity, o.density, o.glow, o.lineWidth);
  };

  const drawLayer = (l: CustomVisualizerLayer, state: LayerState, f: Frame, sums: Record<ReactionTarget, number>, colors: Colors, w: number, h: number) => {
    const { painter, bands } = state;
    const energy = averageEnergy(bands);
    const alpha = l.opacity * Math.max(0, Math.min(1, 1 + sums.opacity));
    const scale = l.scale * Math.max(0.05, 1 + sums.height);
    const line = f.options.lineWidth * (l.thickness ?? LAYER_USUAL.thickness) * Math.max(0.1, 1 + sums.thickness * 2);
    const sides = l.sides ?? LAYER_USUAL.sides;
    const density = l.density / 24;
    const t = time * l.speed;
    if (alpha <= 0.002) return;
    switch (l.type) {
      case "bars": {
        const style = l.style ?? LAYER_USUAL.style;
        if (style === "plain") painter.drawPlainBars(w, h, bands, colors[0], scale, l.density, l.mirror, alpha, l.offsetY);
        else painter.drawSpectrum(w, h, bands, energy, colors, scale, alpha, { style, count: l.density, mirrored: l.mirror, peaks: l.peaks ?? LAYER_USUAL.peaks }, l.offsetY);
        break;
      }
      case "wave": return painter.drawWave(w, h, bands, energy, energy, colors, t, scale, density, alpha, line, l.offsetY);
      case "radial": return painter.drawRadial(w, h, bands, energy, colors, t, scale, density, alpha, line, l.offsetY);
      case "rings": return painter.drawRings(w, h, energy, energy, colors, f.now, l.speed, scale, density, alpha, line, l.offsetY);
      case "particles": return painter.drawEmbers(w, h, energy, energy, colors, t, l.speed, scale, density, alpha, l.offsetY);
      case "starfield": return painter.drawStarfield(w, h, energy, energy, colors, l.speed, scale, density, alpha, line, l.offsetY);
      case "grid": return painter.drawNeonGrid(w, h, bands, energy, colors, time, l.speed, scale, density, alpha, line, l.offsetY);
      case "orb": return painter.drawPlasmaOrb(w, h, bands, energy, colors, t, scale, density, alpha, line, l.offsetY);
      case "line": return painter.drawLine(w, h, bands, colors, t, scale, l.density, l.mirror, alpha, line, l.offsetY);
      case "shape": return painter.drawShape(w, h, bands, energy, colors, t, scale, l.density, sides, alpha, line, l.offsetY);
      case "tunnel": return painter.drawTunnel(w, h, bands, energy, colors, t, l.speed, scale, l.density, sides, alpha, line, l.offsetY);
      case "dots": return painter.drawDots(w, h, bands, colors, t, scale, l.density, alpha, l.offsetY);
      case "blobs": return painter.drawBlobs(w, h, bands, colors, t, scale, l.density, alpha, l.offsetY);
    }
  };

  const layerColors = (l: CustomVisualizerLayer, colors: Colors, hue: number): Colors => {
    const style = l.colorStyle ?? LAYER_USUAL.colorStyle;
    if (style === "rainbow") return [0, 115, 230].map((step) => hslToRgb(time * 32 + step + hue, 0.85, 0.58)) as Colors;
    const first = l.color ? hexToRgb(l.color) : colors[l.colorIndex];
    const all: Colors = style === "single" ? [first, first, first] : [first, colors[(l.colorIndex + 1) % 3], colors[(l.colorIndex + 2) % 3]];
    return hue ? (all.map((c) => turnHue(c, hue)) as Colors) : all;
  };

  /** Fades what was drawn before, and moves it when the trails should. */
  const fadeTrails = (ctx: CanvasRenderingContext2D, from: HTMLCanvasElement, preset: CustomVisualizerPreset, w: number, h: number) => {
    const { backgroundFade, zoom = 0, twist = 0 } = preset;
    if (backgroundFade >= NO_TRAILS) return ctx.clearRect(0, 0, w, h);
    const kept = Math.pow(1 - backgroundFade, scene.step);
    if (!zoom && !twist) {
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = `rgba(0, 0, 0, ${(1 - kept).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      return;
    }
    const before = spare("trails", w, h);
    before.ctx.clearRect(0, 0, w, h);
    before.ctx.drawImage(from, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.globalAlpha = kept;
    ctx.translate(w / 2, h / 2);
    ctx.rotate(twist * 0.06 * scene.step);
    const grow = Math.pow(1 + zoom * 0.08, scene.step);
    ctx.scale(grow, grow);
    ctx.drawImage(before.canvas, -w / 2, -h / 2);
    ctx.restore();
  };

  /** Bright parts spill over their edges. Small copies drawn large do the blurring, because Safari's canvas has no blur. */
  const drawBloom = (from: HTMLCanvasElement, amount: number, w: number, h: number) => {
    // Going back and forth between the graphics card and the processor takes 30 times longer than the drawing itself, so the
    // small copies only use a corner of a larger canvas
    const least = w * h >= SMALLEST_ON_GPU ** 2 ? SMALLEST_ON_GPU : 1;
    let source = { canvas: from, w, h };
    screen.save();
    screen.globalCompositeOperation = "lighter";
    screen.globalAlpha = Math.min(1, amount * 0.6);
    for (const size of BLOOM_SIZES) {
      const [sw, sh] = [Math.max(1, Math.round(w / size)), Math.max(1, Math.round(h / size))];
      const small = spare(`bloom${size}`, Math.max(least, sw + 1), Math.max(least, sh + 1));
      small.ctx.clearRect(0, 0, sw + 1, sh + 1);
      // The right and bottom edges would blend with the empty pixels next to them, so each goes on for one more
      for (const [x, y] of [[1, 0], [0, 1], [0, 0]]) {
        small.ctx.clearRect(0, 0, sw, sh);
        small.ctx.drawImage(source.canvas, 0, 0, source.w, source.h, x, y, sw, sh);
      }
      screen.drawImage(small.canvas, 0, 0, sw, sh, 0, 0, w, h);
      source = { canvas: small.canvas, w: sw, h: sh };
    }
    screen.restore();
  };

  const drawPreset = (preset: CustomVisualizerPreset, f: Frame, w: number, h: number, dt: number) => {
    const bloom = f.light ? 0 : preset.bloom ?? 0;
    // With bloom the layers are drawn on their own canvas, or the trails would bloom again and again
    const target = bloom ? spare("scene", w, h) : { canvas, ctx: screen };
    const { ctx } = target;
    fadeTrails(ctx, target.canvas, preset, w, h);

    let colors: Colors;
    if (preset.useAlbumColors) {
      colors = f.colors;
      shownPresetColors = f.colors.map((c) => [...c]) as Colors;
    } else {
      const targetColors = preset.palette.map(hexToRgb) as Colors;
      if (!shownPresetColors || f.reducedMotion) {
        shownPresetColors = targetColors.map((c) => [...c]) as Colors;
      } else {
        const blend = Math.min(1, 1 - Math.exp(-dt * 7.5));
        shownPresetColors = shownPresetColors.map((color, c) =>
          color.map((v, i) => v + (targetColors[c][i] - v) * blend)
        ) as Colors;
      }
      colors = shownPresetColors;
    }
    const { bands, bass, energy } = f.levels;
    const sources = { bass, energy, mid: averageEnergy(bands.slice(5, 11)), treble: averageEnergy(bands.slice(11)), beat: kick };
    const next = new Map<string, LayerState>();

    preset.layers.forEach((layer) => {
      if (!layer.enabled) return;
      const key = `${layer.id}:${layer.type}`;
      const state = states.get(key) ?? { painter: createPainter(scene), bands: new Array(BAND_COUNT).fill(0), spun: 0 };
      next.set(key, state);
      const heard = layerBands(bands, layer);
      const keep = Math.pow(layer.smoothing ?? LAYER_USUAL.smoothing, scene.step);
      state.bands = heard.map((level, i) => state.bands[i] * keep + level * (1 - keep));
      state.spun = (state.spun + ((layer.spin ?? 0) * scene.step) / 30) % 360;

      const sums = reactionSums(layer, sources, clock);
      const shown = layerColors(layer, colors, sums.hue * 180);
      const size = (layer.size ?? LAYER_USUAL.size) * Math.max(0.05, 1 + sums.size);
      const turn = (((layer.rotation ?? 0) + state.spun + sums.turn * 90) * Math.PI) / 180;
      const x = (layer.offsetX ?? 0) + sums.x * 0.4;
      const y = sums.y * 0.4;
      const copies = layer.copies ?? LAYER_USUAL.copies;
      const blend = layer.blend ?? preset.blendMode;
      const [cx, cy] = [w * 0.5, h * (0.5 + layer.offsetY)];

      const place = (extraTurn = 0) => {
        ctx.translate(cx + x * w, cy + y * h);
        ctx.rotate(turn + extraTurn);
        ctx.scale(size, size);
        ctx.translate(-cx, -cy);
      };

      ctx.save();
      ctx.globalCompositeOperation = blend === "cut" ? "destination-out" : blend;
      if (copies === 1) {
        place();
        scene.ctx = ctx;
        drawLayer(layer, state, f, sums, shown, w, h);
      } else {
        // Drawn once and stamped, so more copies cost little
        const stamp = spare("copies", w, h);
        stamp.ctx.clearRect(0, 0, w, h);
        stamp.ctx.save();
        stamp.ctx.globalCompositeOperation = blend === "cut" ? "source-over" : blend;
        scene.ctx = stamp.ctx;
        drawLayer(layer, state, f, sums, shown, w, h);
        stamp.ctx.restore();
        ctx.globalAlpha = 1 / Math.sqrt(copies);
        for (let i = 0; i < copies; i++) {
          ctx.save();
          place((i / copies) * Math.PI * 2);
          ctx.drawImage(stamp.canvas, 0, 0);
          ctx.restore();
        }
      }
      ctx.restore();
    });
    states = next;
    scene.ctx = screen;

    if (bloom) {
      screen.clearRect(0, 0, w, h);
      screen.drawImage(target.canvas, 0, 0);
      drawBloom(target.canvas, bloom, w, h);
    }
  };

  return {
    draw(f: Frame) {
      const { width: w, height: h } = canvas;
      const dt = Math.min(0.05, Math.max(0, (f.now - last) / 1000) || 0.03);
      last = f.now;
      time += dt * f.options.speed;
      clock += dt;
      scene.step = dt * 30;
      scene.playing = f.playing;
      scene.onBeat = f.phase !== null && scene.phase !== null && f.phase < scene.phase - 0.5;
      scene.phase = f.phase;

      const { bass } = f.levels;
      if (f.phase !== null) kick = (1 - f.phase) ** 3;
      else kick = bass - lastBass > 0.05 && bass > 0.2 ? 1 : kick * Math.pow(0.82, scene.step);
      lastBass = lastBass * 0.5 + bass * 0.5;

      let justSwitched = false;
      if (activeShow !== null && !isSameShow(activeShow, f.show)) {
        justSwitched = true;
        if (!f.light && !f.reducedMotion && hasDrawn && w > 0 && h > 0) {
          const snap = spare("prevShow", w, h);
          snap.ctx.clearRect(0, 0, w, h);
          snap.ctx.drawImage(canvas, 0, 0, w, h);
          crossfadeRemaining = CROSSFADE_DURATION;
        } else {
          crossfadeRemaining = 0;
        }
        screen.clearRect(0, 0, w, h);
        const sceneSpare = extra.get("scene");
        if (sceneSpare) sceneSpare.getContext("2d")?.clearRect(0, 0, sceneSpare.width, sceneSpare.height);
        states.clear();
      }
      activeShow = f.show;

      if (f.light || f.reducedMotion) {
        crossfadeRemaining = 0;
      }
      const wasCrossfading = crossfadeRemaining > 0;
      if (wasCrossfading && !justSwitched) {
        const nextBuf = extra.get("nextShow");
        if (nextBuf && nextBuf.width === w && nextBuf.height === h) {
          screen.clearRect(0, 0, w, h);
          screen.drawImage(nextBuf, 0, 0, w, h);
        }
      }

      if (typeof f.show === "string") {
        shownPresetColors = f.colors.map((c) => [...c]) as Colors;
        screen.clearRect(0, 0, w, h);
        drawBuiltIn(f.show, f, w, h);
      } else {
        drawPreset(f.show, f, w, h, dt);
      }
      hasDrawn = true;

      if (wasCrossfading) {
        crossfadeRemaining = Math.max(0, crossfadeRemaining - dt);
        if (crossfadeRemaining > 0 && w > 0 && h > 0) {
          const nextBuf = spare("nextShow", w, h);
          nextBuf.ctx.clearRect(0, 0, w, h);
          nextBuf.ctx.drawImage(canvas, 0, 0, w, h);

          const progress = 1 - crossfadeRemaining / CROSSFADE_DURATION;
          const eased = progress * progress * (3 - 2 * progress);
          const prevBuf = extra.get("prevShow");

          screen.clearRect(0, 0, w, h);
          if (prevBuf) {
            screen.save();
            screen.globalAlpha = Math.max(0, Math.min(1, 1 - eased));
            screen.drawImage(prevBuf, 0, 0, w, h);
            screen.restore();
          }
          screen.save();
          screen.globalCompositeOperation = "lighter";
          screen.globalAlpha = Math.max(0, Math.min(1, eased));
          screen.drawImage(nextBuf.canvas, 0, 0, w, h);
          screen.restore();
        }
      }
    },
  };
}
