import { useEffect, useRef } from "react";
import { beatPhase, withBeat } from "@/lib/audio/beat";
import { currentBeat } from "@/lib/audio/beatSync";
import { addFrameMeter, FrameLimiter } from "@/lib/audio/frameStats";
import {
  type AudioVisualizerFrame,
  subscribeAudioFrame,
  useAudioVisualizerStore,
} from "@/lib/audio/systemAudioVisualizer";
import {
  type BackgroundEffect,
  type CustomBandRange,
  type CustomVisualizerLayer,
  useAppStore,
} from "@/store/appStore";

interface BackdropVisualizerCanvasProps {
  effect: Exclude<BackgroundEffect, "aurora">;
  palette: [string, string, string];
  isPlaying: boolean;
}

type Rgb = [number, number, number];

function parseRgba(color: string): Rgb {
  const m = color.match(/(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (!m) return [29, 185, 84];
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace("#", "").trim();
  if (clean.length !== 6) return [29, 185, 84];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function hslToRgb(h: number, s: number, l: number): Rgb {
  const hh = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0,
    g = 0,
    b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

function rgba([r, g, b]: Rgb, a: number): string {
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

interface EmberParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  colorIdx: number;
  phase: number;
}

interface StarParticle {
  x: number;
  y: number;
  z: number;
  pz: number;
  colorIdx: number;
}

interface PulseRing {
  radius: number;
  speed: number;
  alpha: number;
  lineWidth: number;
  colorIdx: number;
}

function sliceBandsByRange(bands: number[], range: CustomBandRange): number[] {
  if (range === "bass") return bands.slice(0, 5);
  if (range === "mid") return bands.slice(5, 11);
  if (range === "treble") return bands.slice(11, 16);
  return bands;
}

function averageEnergy(arr: number[]): number {
  if (arr.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i];
  return sum / arr.length;
}

export function BackdropVisualizerCanvas({
  effect,
  palette,
  isPlaying,
}: BackdropVisualizerCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const visualizerActive = useAudioVisualizerStore((s) => s.active);

  const targetPaletteRef = useRef<[Rgb, Rgb, Rgb]>([
    parseRgba(palette[0]),
    parseRgba(palette[1]),
    parseRgba(palette[2]),
  ]);
  targetPaletteRef.current = [
    parseRgba(palette[0]),
    parseRgba(palette[1]),
    parseRgba(palette[2]),
  ];
  const paletteRef = useRef<[Rgb, Rgb, Rgb]>([
    [...targetPaletteRef.current[0]] as Rgb,
    [...targetPaletteRef.current[1]] as Rgb,
    [...targetPaletteRef.current[2]] as Rgb,
  ]);

  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const visualizerActiveRef = useRef(visualizerActive);
  visualizerActiveRef.current = visualizerActive;

  const audioRef = useRef<AudioVisualizerFrame>({
    bands: new Array(16).fill(0),
    bass: 0,
    energy: 0,
  });

  useEffect(() => {
    if (!visualizerActive) {
      audioRef.current = { bands: new Array(16).fill(0), bass: 0, energy: 0 };
      return;
    }
    return subscribeAudioFrame((frame) => {
      audioRef.current = frame;
    });
  }, [visualizerActive]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    // Render at half resolution for silky aesthetics and minimal GPU overhead
    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const w = Math.max(320, Math.floor(parent.clientWidth * 0.5));
      const h = Math.max(180, Math.floor(parent.clientHeight * 0.5));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };
    resize();
    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    const embers: EmberParticle[] = Array.from({ length: 96 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      vx: (Math.random() - 0.5) * 0.0014,
      vy: -(0.0008 + Math.random() * 0.0022),
      radius: 2 + Math.random() * 5.2,
      colorIdx: i % 3,
      phase: Math.random() * Math.PI * 2,
    }));

    const stars: StarParticle[] = Array.from({ length: 140 }, (_, i) => ({
      x: (Math.random() - 0.5) * 2,
      y: (Math.random() - 0.5) * 2,
      z: Math.random() * 0.95 + 0.05,
      pz: 1,
      colorIdx: i % 3,
    }));

    const rings: PulseRing[] = [];
    const peakHolds = new Float32Array(64);
    let smoothBass = 0;
    let lastRingAt = 0;
    let lastDraw = 0;
    /** Time since the last frame, where 1 is a frame at 30 FPS. Keeps motion the same speed at any frame rate. */
    let step = 1;
    /** Null while there's no beat to follow. */
    let phase: number | null = null;
    /** Whether a beat came since the last frame. */
    let onBeat = false;
    const limiter = new FrameLimiter();
    const frames = addFrameMeter();
    let t = 0;
    let rafId = 0;

    const getBands = (time: number): { bands: number[]; bass: number; energy: number } => {
      if (visualizerActiveRef.current) {
        return audioRef.current;
      }
      if (!isPlayingRef.current) {
        return { bands: new Array(16).fill(0.04), bass: 0.04, energy: 0.04 };
      }
      const bands = Array.from({ length: 16 }, (_, i) => {
        const wave =
          0.14 +
          Math.sin(time * 2.1 + i * 0.55) * 0.07 +
          Math.cos(time * 1.3 - i * 0.35) * 0.05;
        return Math.max(0.04, wave);
      });
      const bass = 0.18 + Math.sin(time * 2.4) * 0.09;
      return { bands, bass, energy: 0.16 };
    };

    const resolveColors = (time: number): [Rgb, Rgb, Rgb] => {
      const { visualizerOptions, activeAccentHex } = useAppStore.getState();
      if (visualizerOptions.colorMode === "rainbow") {
        const base = (time * 32) % 360;
        return [
          hslToRgb(base, 0.85, 0.58),
          hslToRgb(base + 115, 0.85, 0.58),
          hslToRgb(base + 230, 0.85, 0.58),
        ];
      }
      if (visualizerOptions.colorMode === "custom") {
        return [
          hexToRgb(visualizerOptions.customColors[0]),
          hexToRgb(visualizerOptions.customColors[1]),
          hexToRgb(visualizerOptions.customColors[2]),
        ];
      }
      if (visualizerOptions.colorMode === "accent") {
        const c = hexToRgb(activeAccentHex);
        return [
          c,
          [Math.min(255, c[0] + 45), Math.min(255, c[1] + 25), Math.min(255, c[2] + 55)],
          [Math.max(0, c[0] - 35), Math.min(255, c[1] + 40), Math.min(255, c[2] + 35)],
        ];
      }
      return paletteRef.current;
    };

    const drawSpectrum = (
      w: number,
      h: number,
      bands: number[],
      bass: number,
      colors: [Rgb, Rgb, Rgb],
      intensity: number,
      glowMul: number
    ) => {
      const { eqStyle, eqBarCount, eqMirrored, eqPeakCaps } = useAppStore.getState();
      const count = Math.max(12, Math.min(64, eqBarCount));
      const gap = Math.max(1.5, Math.min(5, (w / count) * 0.22));
      const barW = Math.max(2, (w - gap * (count + 1)) / count);
      const maxH = (eqStyle === "mirror" ? h * 0.34 : h * 0.56) * intensity;
      const baseY = eqStyle === "mirror" ? h * 0.54 : h * 0.94;

      const glow = ctx.createRadialGradient(w * 0.5, baseY, 10, w * 0.5, baseY, w * 0.55);
      glow.addColorStop(0, rgba(colors[0], (0.22 + bass * 0.32) * glowMul));
      glow.addColorStop(0.55, rgba(colors[1], (0.1 + bass * 0.14) * glowMul));
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, eqStyle === "mirror" ? h * 0.15 : h * 0.32, w, h * 0.72);

      const levels = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const u = eqMirrored
          ? Math.abs(i - (count - 1) / 2) / Math.max(1, (count - 1) / 2)
          : i / Math.max(1, count - 1);
        const bandPos = u * (bands.length - 1);
        const bandIdx = Math.min(bands.length - 1, Math.floor(bandPos));
        const nextIdx = Math.min(bands.length - 1, bandIdx + 1);
        const frac = bandPos - bandIdx;
        const level = (bands[bandIdx] ?? 0) * (1 - frac) + (bands[nextIdx] ?? 0) * frac;
        levels[i] = level;

        if (level >= peakHolds[i]) peakHolds[i] = level;
        else peakHolds[i] = Math.max(level, peakHolds[i] - 0.016 * step);
      }

      if (eqStyle === "wave") {
        ctx.beginPath();
        ctx.moveTo(0, baseY);
        for (let i = 0; i < count; i++) {
          const x = gap + i * (barW + gap) + barW * 0.5;
          const y = baseY - Math.max(3, levels[i] * maxH);
          if (i === 0) ctx.lineTo(x, y);
          else {
            const prevX = gap + (i - 1) * (barW + gap) + barW * 0.5;
            const prevY = baseY - Math.max(3, levels[i - 1] * maxH);
            const midX = (prevX + x) * 0.5;
            ctx.quadraticCurveTo(prevX, prevY, midX, (prevY + y) * 0.5);
          }
        }
        ctx.lineTo(w, baseY);
        ctx.closePath();

        const grad = ctx.createLinearGradient(0, baseY - maxH, 0, baseY);
        grad.addColorStop(0, rgba(colors[0], 0.65 * glowMul));
        grad.addColorStop(0.55, rgba(colors[1], 0.35 * glowMul));
        grad.addColorStop(1, rgba(colors[2], 0.04));
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.strokeStyle = rgba(colors[0], 0.85 * glowMul);
        ctx.lineWidth = 2;
        ctx.stroke();
        return;
      }

      for (let i = 0; i < count; i++) {
        const u = eqMirrored
          ? Math.abs(i - (count - 1) / 2) / Math.max(1, (count - 1) / 2)
          : i / Math.max(1, count - 1);
        const level = levels[i];
        const barH = Math.max(3, level * maxH);
        const x = gap + i * (barW + gap);
        const c = u < 0.35 ? colors[0] : u < 0.7 ? colors[1] : colors[2];

        if (eqStyle === "segmented") {
          const segH = 4;
          const segGap = 2.5;
          const step = segH + segGap;
          const numSegs = Math.max(1, Math.floor(barH / step));
          for (let s = 0; s < numSegs; s++) {
            const segY = baseY - (s + 1) * step;
            const ratio = s / Math.max(1, Math.floor(maxH / step));
            const segColor = ratio > 0.72 ? colors[2] : ratio > 0.38 ? colors[1] : colors[0];
            ctx.fillStyle = rgba(segColor, (0.5 + ratio * 0.45) * glowMul);
            ctx.fillRect(x, segY, barW, segH);
          }
          if (eqPeakCaps) {
            const capY = baseY - Math.max(segH, peakHolds[i] * maxH) - 3;
            ctx.fillStyle = rgba(c, 0.92 * glowMul);
            ctx.fillRect(x, capY, barW, 2.5);
          }
        } else if (eqStyle === "dots") {
          const dotR = Math.max(1.8, Math.min(barW * 0.44, 5));
          const cx = x + barW * 0.5;
          const cy = baseY - barH;
          const trailSteps = Math.max(1, Math.floor(barH / (dotR * 3.1)));
          for (let s = 0; s < trailSteps; s++) {
            const ty = baseY - (s + 0.5) * (dotR * 3.1);
            const alpha = (0.14 + (s / Math.max(1, trailSteps)) * 0.42) * glowMul;
            ctx.fillStyle = rgba(c, alpha);
            ctx.beginPath();
            ctx.arc(cx, ty, dotR * 0.72, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = rgba(c, 0.95 * glowMul);
          ctx.beginPath();
          ctx.arc(cx, cy, dotR * 1.05, 0, Math.PI * 2);
          ctx.fill();
          if (eqPeakCaps) {
            const capY = baseY - Math.max(4, peakHolds[i] * maxH) - dotR * 1.4;
            ctx.fillStyle = rgba(c, 0.55 * glowMul);
            ctx.beginPath();
            ctx.arc(cx, capY, dotR * 0.65, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (eqStyle === "mirror") {
          const radius = Math.min(barW * 0.45, 5);
          const grad = ctx.createLinearGradient(0, baseY - barH, 0, baseY + barH);
          grad.addColorStop(0, rgba(c, 0.85 * glowMul));
          grad.addColorStop(0.5, rgba(c, (0.35 + level * 0.35) * glowMul));
          grad.addColorStop(1, rgba(c, 0.85 * glowMul));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.roundRect(x, baseY - barH, barW, barH * 2, radius);
          ctx.fill();
          if (eqPeakCaps) {
            const capOffset = Math.max(4, peakHolds[i] * maxH) + 3;
            ctx.fillStyle = rgba(c, 0.88 * glowMul);
            ctx.fillRect(x, baseY - capOffset, barW, 2);
            ctx.fillRect(x, baseY + capOffset - 2, barW, 2);
          }
        } else {
          const y = baseY - barH;
          const grad = ctx.createLinearGradient(0, y, 0, baseY);
          grad.addColorStop(0, rgba(c, (0.72 + level * 0.25) * glowMul));
          grad.addColorStop(1, rgba(c, 0.1 * glowMul));
          ctx.fillStyle = grad;
          const radius = Math.min(barW * 0.45, 6);
          ctx.beginPath();
          ctx.roundRect(x, y, barW, barH, [radius, radius, 1, 1]);
          ctx.fill();
          if (eqPeakCaps) {
            const capY = baseY - Math.max(4, peakHolds[i] * maxH) - 3.5;
            ctx.fillStyle = rgba(c, 0.9 * glowMul);
            ctx.beginPath();
            ctx.roundRect(x, capY, barW, 2.2, 2);
            ctx.fill();
          }
          ctx.fillStyle = rgba(c, 0.14 * level * glowMul);
          ctx.fillRect(x, baseY + 2, barW, Math.min(h - baseY - 2, barH * 0.22));
        }
      }
    };

    const drawWave = (
      w: number,
      h: number,
      bands: number[],
      bass: number,
      energy: number,
      colors: [Rgb, Rgb, Rgb],
      time: number,
      intensity: number,
      density: number,
      glowMul: number,
      lineWidth: number,
      offsetY = 0
    ) => {
      const mid = averageEnergy(bands.slice(5, 9));
      const treble = averageEnergy(bands.slice(11, 15));
      const layerCount = Math.max(2, Math.min(5, Math.round(3 * density)));
      const yShift = offsetY * h;

      const steps = 42;
      for (let l = 0; l < layerCount; l++) {
        const ratio = l / Math.max(1, layerCount - 1);
        const drive = l === 0 ? bass : l === 1 ? mid : treble;
        const amp = (12 + drive * h * (0.21 - ratio * 0.04)) * intensity;
        const freq = 1.5 + l * 0.7;
        const dir = l % 2 === 0 ? 1 : -1;
        const speed = (1.3 + l * 0.55) * dir;
        const yBase = h * (0.58 + ratio * 0.2) + yShift;
        const color = colors[l % 3];
        const alpha = (0.34 - ratio * 0.08) * glowMul;

        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const x = u * w;
          const bIdx = Math.min(bands.length - 1, Math.floor(u * (bands.length - 1)));
          const localBoost = 0.65 + (bands[bIdx] ?? 0) * 0.9 * intensity;
          const envelope = Math.sin(u * Math.PI);
          const y =
            yBase +
            Math.sin(u * Math.PI * 2 * freq + time * speed) *
              amp *
              localBoost *
              (0.45 + envelope * 0.55);
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();

        const grad = ctx.createLinearGradient(0, yBase - amp, 0, h);
        grad.addColorStop(0, rgba(color, alpha + energy * 0.22 * glowMul));
        grad.addColorStop(1, rgba(color, 0.02));
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.strokeStyle = rgba(color, (0.42 + energy * 0.35) * glowMul);
        ctx.lineWidth = Math.max(1, lineWidth * 0.72);
        ctx.stroke();
      }
    };

    const drawRings = (
      w: number,
      h: number,
      bass: number,
      energy: number,
      colors: [Rgb, Rgb, Rgb],
      now: number,
      speedMul: number,
      intensity: number,
      density: number,
      glowMul: number,
      lineWidth: number,
      offsetY = 0
    ) => {
      const cx = w * 0.5;
      const cy = h * (0.5 + offsetY);
      const maxR = Math.hypot(cx, cy) * 1.05;
      const maxRings = Math.max(6, Math.min(26, Math.round(14 * density)));
      const minGapMs = Math.max(90, Math.round(190 / density));

      const delta = bass - smoothBass;
      const keep = Math.pow(0.8, step);
      smoothBass = smoothBass * keep + bass * (1 - keep);
      const beatHit = (phase === null ? delta > 0.055 && bass > 0.22 : onBeat && bass > 0.05) && now - lastRingAt > minGapMs;
      const idleHit = phase === null && isPlayingRef.current && now - lastRingAt > Math.round(1200 / density);

      if ((beatHit || idleHit) && rings.length < maxRings) {
        lastRingAt = now;
        rings.push({
          radius: Math.min(w, h) * 0.08,
          speed: (1.8 + bass * 5.2 * intensity) * speedMul,
          alpha: (beatHit ? 0.5 + bass * 0.4 : 0.28) * glowMul,
          lineWidth: (beatHit ? lineWidth + bass * 3.5 * intensity : lineWidth * 0.85),
          colorIdx: Math.floor(Math.random() * 3),
        });
      }

      const haloR = Math.min(w, h) * (0.18 + bass * 0.22 * intensity);
      const halo = ctx.createRadialGradient(cx, cy, 4, cx, cy, haloR);
      halo.addColorStop(0, rgba(colors[0], (0.26 + energy * 0.32) * glowMul));
      halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
      ctx.fill();

      for (let i = rings.length - 1; i >= 0; i--) {
        const ring = rings[i];
        ring.radius += ring.speed * step;
        const life = 1 - ring.radius / maxR;
        if (life <= 0) {
          rings.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(cx, cy, ring.radius, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(colors[ring.colorIdx], ring.alpha * life * life);
        ctx.lineWidth = Math.max(0.8, ring.lineWidth * life);
        ctx.stroke();
      }
    };

    const drawEmbers = (
      w: number,
      h: number,
      bass: number,
      energy: number,
      colors: [Rgb, Rgb, Rgb],
      time: number,
      speedMul: number,
      intensity: number,
      density: number,
      glowMul: number
    ) => {
      const activeCount = Math.max(12, Math.min(embers.length, Math.round(42 * density)));
      const velMul = (isPlayingRef.current ? 1 + bass * 3.8 * intensity : 0.3) * speedMul * step;

      for (let i = 0; i < activeCount; i++) {
        const p = embers[i];
        p.x += p.vx * velMul + Math.sin(time * 1.1 + p.phase) * 0.0005 * speedMul * step;
        p.y += p.vy * velMul;

        if (p.y < -0.08) {
          p.y = 1.08;
          p.x = Math.random();
        }
        if (p.x < -0.06) p.x = 1.06;
        if (p.x > 1.06) p.x = -0.06;

        const px = p.x * w;
        const py = p.y * h;
        const r = p.radius * (0.85 + bass * 1.15 * intensity);
        const c = colors[p.colorIdx];
        const alpha = Math.min(0.92, (0.24 + energy * 0.55) * glowMul);

        const g = ctx.createRadialGradient(px, py, 0, px, py, r * 2.4);
        g.addColorStop(0, rgba(c, alpha));
        g.addColorStop(0.5, rgba(c, alpha * 0.35));
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, r * 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const drawRadial = (
      w: number,
      h: number,
      bands: number[],
      bass: number,
      colors: [Rgb, Rgb, Rgb],
      time: number,
      intensity: number,
      density: number,
      glowMul: number,
      lineWidth: number,
      offsetY = 0
    ) => {
      const cx = w * 0.5;
      const cy = h * (0.5 + offsetY);
      const baseR = Math.min(w, h) * (0.22 + bass * 0.06 * intensity);
      const maxLen = Math.min(w, h) * 0.24 * intensity;
      const count = Math.max(20, Math.min(96, Math.round(48 * density)));
      const rot = time * 0.25;

      // Soft center glow
      const halo = ctx.createRadialGradient(cx, cy, baseR * 0.4, cx, cy, baseR + maxLen);
      halo.addColorStop(0, rgba(colors[0], (0.22 + bass * 0.25) * glowMul));
      halo.addColorStop(0.6, rgba(colors[1], 0.08 * glowMul));
      halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR + maxLen, 0, Math.PI * 2);
      ctx.fill();

      ctx.lineCap = "round";
      for (let i = 0; i < count; i++) {
        const u = i / count;
        const mirrorU = u <= 0.5 ? u * 2 : (1 - u) * 2;
        const bIdx = Math.min(bands.length - 1, Math.floor(mirrorU * (bands.length - 1)));
        const val = bands[bIdx] ?? 0;
        const len = Math.max(4, val * maxLen);
        const angle = u * Math.PI * 2 + rot;
        const x1 = cx + Math.cos(angle) * baseR;
        const y1 = cy + Math.sin(angle) * baseR;
        const x2 = cx + Math.cos(angle) * (baseR + len);
        const y2 = cy + Math.sin(angle) * (baseR + len);
        const c = mirrorU < 0.35 ? colors[0] : mirrorU < 0.7 ? colors[1] : colors[2];

        ctx.strokeStyle = rgba(c, (0.45 + val * 0.5) * glowMul);
        ctx.lineWidth = Math.max(1.5, lineWidth);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }

      // Inner halo ring
      ctx.strokeStyle = rgba(colors[0], (0.4 + bass * 0.45) * glowMul);
      ctx.lineWidth = Math.max(1.2, lineWidth * 0.7);
      ctx.beginPath();
      ctx.arc(cx, cy, baseR - 2, 0, Math.PI * 2);
      ctx.stroke();
    };

    const drawStarfield = (
      w: number,
      h: number,
      bass: number,
      energy: number,
      colors: [Rgb, Rgb, Rgb],
      speedMul: number,
      intensity: number,
      density: number,
      glowMul: number,
      lineWidth: number,
      offsetY = 0
    ) => {
      const cx = w * 0.5;
      const cy = h * (0.5 + offsetY);
      const activeCount = Math.max(24, Math.min(stars.length, Math.round(76 * density)));
      const warpSpeed = (isPlayingRef.current ? 0.008 + (bass * 0.035 + energy * 0.015) * intensity : 0.002) * speedMul * step;

      ctx.lineCap = "round";
      for (let i = 0; i < activeCount; i++) {
        const s = stars[i];
        s.pz = s.z;
        s.z -= warpSpeed;
        if (s.z <= 0.02) {
          s.x = (Math.random() - 0.5) * 2;
          s.y = (Math.random() - 0.5) * 2;
          s.z = 1;
          s.pz = 1;
        }
        const sx = cx + (s.x / s.z) * w * 0.45;
        const sy = cy + (s.y / s.z) * h * 0.45;
        const px = cx + (s.x / s.pz) * w * 0.45;
        const py = cy + (s.y / s.pz) * h * 0.45;

        if (sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) {
          s.z = 1;
          s.pz = 1;
          continue;
        }

        const depthAlpha = Math.min(1, (1 - s.z) * 1.15) * glowMul;
        const c = colors[s.colorIdx];
        ctx.strokeStyle = rgba(c, depthAlpha * 0.85);
        ctx.lineWidth = Math.max(1, (1 - s.z) * lineWidth * 1.35);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(sx, sy);
        ctx.stroke();
      }
    };

    const drawNeonGrid = (
      w: number,
      h: number,
      bands: number[],
      bass: number,
      colors: [Rgb, Rgb, Rgb],
      time: number,
      speedMul: number,
      intensity: number,
      density: number,
      glowMul: number,
      lineWidth: number,
      offsetY = 0
    ) => {
      const horizonY = h * (0.54 + offsetY);
      const cx = w * 0.5;

      // Retro horizon sun glow
      const sunR = Math.min(w, h) * (0.16 + bass * 0.06 * intensity);
      const sunGrad = ctx.createRadialGradient(cx, horizonY - sunR * 0.2, 4, cx, horizonY - sunR * 0.2, sunR * 1.7);
      sunGrad.addColorStop(0, rgba(colors[0], (0.5 + bass * 0.35) * glowMul));
      sunGrad.addColorStop(0.55, rgba(colors[1], 0.2 * glowMul));
      sunGrad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = sunGrad;
      ctx.beginPath();
      ctx.arc(cx, horizonY - sunR * 0.2, sunR * 1.7, 0, Math.PI * 2);
      ctx.fill();

      // Audio horizon skyline
      ctx.beginPath();
      const segs = 32;
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const x = u * w;
        const bIdx = Math.min(bands.length - 1, Math.floor(Math.abs(u - 0.5) * 2 * (bands.length - 1)));
        const amp = (bands[bIdx] ?? 0) * h * 0.2 * intensity;
        const y = horizonY - amp * Math.sin(u * Math.PI);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = rgba(colors[1], 0.78 * glowMul);
      ctx.lineWidth = Math.max(1.2, lineWidth * 0.85);
      ctx.stroke();

      // Perspective vertical grid lines
      const vLines = Math.max(8, Math.min(28, Math.round(14 * density)));
      ctx.strokeStyle = rgba(colors[0], 0.34 * glowMul);
      ctx.lineWidth = Math.max(0.8, lineWidth * 0.5);
      for (let i = -vLines; i <= vLines; i++) {
        const topX = cx + i * (w / (vLines * 2.2));
        const botX = cx + i * (w / (vLines * 0.48));
        ctx.beginPath();
        ctx.moveTo(topX, horizonY);
        ctx.lineTo(botX, h);
        ctx.stroke();
      }

      // Scrolling horizontal perspective lines
      const hLines = Math.max(5, Math.min(18, Math.round(9 * density)));
      const scroll = (time * 0.65 * speedMul) % 1;
      for (let i = 0; i < hLines; i++) {
        const raw = (i + scroll) / hLines;
        const p = raw * raw; // perspective foreshortening
        const y = horizonY + p * (h - horizonY);
        ctx.strokeStyle = rgba(colors[2], (0.14 + p * 0.48) * glowMul);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
    };

    const drawPlasmaOrb = (
      w: number,
      h: number,
      bands: number[],
      bass: number,
      colors: [Rgb, Rgb, Rgb],
      time: number,
      intensity: number,
      density: number,
      glowMul: number,
      lineWidth: number,
      offsetY = 0
    ) => {
      const cx = w * 0.5;
      const cy = h * (0.5 + offsetY);
      const baseR = Math.min(w, h) * (0.21 + bass * 0.08 * intensity);
      const lobes = Math.max(18, Math.min(64, Math.round(32 * density)));

      for (let shell = 0; shell < 3; shell++) {
        const shellScale = 1 + shell * 0.16;
        const c = colors[shell % 3];
        ctx.beginPath();
        for (let i = 0; i <= lobes; i++) {
          const u = i / lobes;
          const angle = u * Math.PI * 2;
          const bIdx = Math.min(bands.length - 1, Math.floor((i % lobes) / lobes * bands.length));
          const val = bands[bIdx] ?? 0;
          const wobble =
            Math.sin(angle * (3 + shell) + time * (1.6 - shell * 0.4)) * 10 * intensity +
            val * baseR * 0.55 * intensity;
          const r = baseR * shellScale + wobble;
          const x = cx + Math.cos(angle) * r;
          const y = cy + Math.sin(angle) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();

        const grad = ctx.createRadialGradient(cx, cy, baseR * 0.15, cx, cy, baseR * shellScale * 1.45);
        grad.addColorStop(0, rgba(c, (0.34 - shell * 0.08) * glowMul));
        grad.addColorStop(1, rgba(c, 0.02));
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.strokeStyle = rgba(c, (0.68 - shell * 0.16) * glowMul);
        ctx.lineWidth = Math.max(1.2, lineWidth * (1 - shell * 0.2));
        ctx.stroke();
      }
    };

    const drawCustomLayer = (
      layer: CustomVisualizerLayer,
      w: number,
      h: number,
      bands: number[],
      colors: [Rgb, Rgb, Rgb],
      time: number,
      now: number,
      lineWidth: number
    ) => {
      const sliced = sliceBandsByRange(bands, layer.bandRange);
      const energy = averageEnergy(sliced);
      const primary = colors[layer.colorIndex];
      const layerColors: [Rgb, Rgb, Rgb] = [
        primary,
        colors[(layer.colorIndex + 1) % 3],
        colors[(layer.colorIndex + 2) % 3],
      ];
      const densityMul = layer.density / 24;

      if (layer.type === "bars") {
        const count = Math.max(8, Math.min(64, layer.density));
        const gap = Math.max(1.5, (w / count) * 0.22);
        const barW = Math.max(2, (w - gap * (count + 1)) / count);
        const maxH = h * 0.42 * layer.scale;
        const baseY = h * (0.75 + layer.offsetY);
        for (let i = 0; i < count; i++) {
          const u = layer.mirror
            ? Math.abs(i - (count - 1) / 2) / Math.max(1, (count - 1) / 2)
            : i / Math.max(1, count - 1);
          const idx = Math.min(sliced.length - 1, Math.floor(u * (sliced.length - 1)));
          const level = sliced[idx] ?? 0;
          const barH = Math.max(3, level * maxH);
          const x = gap + i * (barW + gap);
          ctx.fillStyle = rgba(primary, layer.opacity * (0.5 + level * 0.5));
          ctx.beginPath();
          ctx.roundRect(x, baseY - barH, barW, barH, Math.min(barW * 0.45, 5));
          ctx.fill();
        }
      } else if (layer.type === "wave") {
        drawWave(
          w,
          h,
          sliced.length >= 4 ? sliced : bands,
          energy,
          energy,
          layerColors,
          time * layer.speed,
          layer.scale,
          densityMul,
          layer.opacity,
          lineWidth,
          layer.offsetY
        );
      } else if (layer.type === "radial") {
        drawRadial(
          w,
          h,
          sliced.length >= 4 ? sliced : bands,
          energy,
          layerColors,
          time * layer.speed,
          layer.scale,
          densityMul,
          layer.opacity,
          lineWidth,
          layer.offsetY
        );
      } else if (layer.type === "rings") {
        drawRings(
          w,
          h,
          energy,
          energy,
          layerColors,
          now,
          layer.speed,
          layer.scale,
          densityMul,
          layer.opacity,
          lineWidth,
          layer.offsetY
        );
      } else if (layer.type === "particles") {
        drawEmbers(
          w,
          h,
          energy,
          energy,
          layerColors,
          time * layer.speed,
          layer.speed,
          layer.scale,
          densityMul,
          layer.opacity
        );
      } else if (layer.type === "starfield") {
        drawStarfield(
          w,
          h,
          energy,
          energy,
          layerColors,
          layer.speed,
          layer.scale,
          densityMul,
          layer.opacity,
          lineWidth,
          layer.offsetY
        );
      } else if (layer.type === "grid") {
        drawNeonGrid(
          w,
          h,
          sliced.length >= 4 ? sliced : bands,
          energy,
          layerColors,
          time,
          layer.speed,
          layer.scale,
          densityMul,
          layer.opacity,
          lineWidth,
          layer.offsetY
        );
      } else if (layer.type === "orb") {
        drawPlasmaOrb(
          w,
          h,
          sliced.length >= 4 ? sliced : bands,
          energy,
          layerColors,
          time * layer.speed,
          layer.scale,
          densityMul,
          layer.opacity,
          lineWidth,
          layer.offsetY
        );
      }
    };

    const loop = (now: number) => {
      rafId = window.requestAnimationFrame(loop);
      if (!limiter.due(now, useAppStore.getState().visualizerFps)) return;
      const startedAt = performance.now();
      draw(now);
      frames.meter.add(now, performance.now() - startedAt, canvas.width, canvas.height);
    };

    const draw = (now: number) => {
      const dt = Math.min(0.1, (now - lastDraw) / 1000 || 0.03);
      lastDraw = now;
      step = dt * 30;

      const store = useAppStore.getState();
      const opts = store.visualizerOptions;
      t += dt * opts.speed;

      // Smoothly lerp visualizer album colors toward the new track's palette
      const colorStep = Math.min(1, dt * 3.0);
      for (let ci = 0; ci < 3; ci++) {
        for (let ch = 0; ch < 3; ch++) {
          paletteRef.current[ci][ch] +=
            (targetPaletteRef.current[ci][ch] - paletteRef.current[ci][ch]) * colorStep;
        }
      }

      const w = canvas.width;
      const h = canvas.height;
      const beat = store.beatSync && visualizerActiveRef.current ? currentBeat() : null;
      const lastPhase = phase;
      phase = beat && beatPhase(beat, now);
      onBeat = phase !== null && lastPhase !== null && phase < lastPhase - 0.5;
      const levels = getBands(t);
      const { bands, bass, energy } = phase === null ? levels : withBeat(levels, phase);
      const colors = resolveColors(t);

      if (effect === "custom") {
        const preset =
          store.customVisualizers.find((v) => v.id === store.activeCustomVisualizerId) ??
          store.customVisualizers[0];
        if (!preset) {
          ctx.clearRect(0, 0, w, h);
          return;
        }
        if (preset.backgroundFade >= 0.98) {
          ctx.clearRect(0, 0, w, h);
        } else {
          ctx.save();
          ctx.globalCompositeOperation = "destination-out";
          ctx.fillStyle = `rgba(0, 0, 0, ${(1 - Math.pow(1 - preset.backgroundFade, step)).toFixed(3)})`;
          ctx.fillRect(0, 0, w, h);
          ctx.restore();
        }
        const presetColors: [Rgb, Rgb, Rgb] = preset.useAlbumColors
          ? colors
          : [
              hexToRgb(preset.palette[0]),
              hexToRgb(preset.palette[1]),
              hexToRgb(preset.palette[2]),
            ];
        ctx.save();
        ctx.globalCompositeOperation = preset.blendMode;
        for (const layer of preset.layers) {
          if (!layer.enabled) continue;
          drawCustomLayer(layer, w, h, bands, presetColors, t, now, opts.lineWidth);
        }
        ctx.restore();
        return;
      }

      ctx.clearRect(0, 0, w, h);

      if (effect === "spectrum") {
        drawSpectrum(w, h, bands, bass, colors, opts.intensity, opts.glow);
      } else if (effect === "wave") {
        drawWave(w, h, bands, bass, energy, colors, t, opts.intensity, opts.density, opts.glow, opts.lineWidth);
      } else if (effect === "rings") {
        drawRings(w, h, bass, energy, colors, now, opts.speed, opts.intensity, opts.density, opts.glow, opts.lineWidth);
      } else if (effect === "embers") {
        drawEmbers(w, h, bass, energy, colors, t, opts.speed, opts.intensity, opts.density, opts.glow);
      } else if (effect === "radial") {
        drawRadial(w, h, bands, bass, colors, t, opts.intensity, opts.density, opts.glow, opts.lineWidth);
      } else if (effect === "starfield") {
        drawStarfield(w, h, bass, energy, colors, opts.speed, opts.intensity, opts.density, opts.glow, opts.lineWidth);
      } else if (effect === "matrix") {
        drawNeonGrid(w, h, bands, bass, colors, t, opts.speed, opts.intensity, opts.density, opts.glow, opts.lineWidth);
      } else if (effect === "orb") {
        drawPlasmaOrb(w, h, bands, bass, colors, t, opts.intensity, opts.density, opts.glow, opts.lineWidth);
      }
    };

    rafId = window.requestAnimationFrame(loop);
    return () => {
      window.cancelAnimationFrame(rafId);
      frames.remove();
      ro.disconnect();
    };
  }, [effect]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
