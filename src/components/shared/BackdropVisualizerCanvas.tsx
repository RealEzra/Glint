import { useEffect, useRef } from "react";
import {
  type AudioVisualizerFrame,
  subscribeAudioFrame,
  useAudioVisualizerStore,
} from "@/lib/audio/systemAudioVisualizer";
import { type BackgroundEffect, useAppStore } from "@/store/appStore";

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

interface PulseRing {
  radius: number;
  speed: number;
  alpha: number;
  lineWidth: number;
  colorIdx: number;
}

export function BackdropVisualizerCanvas({
  effect,
  palette,
  isPlaying,
}: BackdropVisualizerCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const visualizerActive = useAudioVisualizerStore((s) => s.active);

  const paletteRef = useRef<[Rgb, Rgb, Rgb]>([
    parseRgba(palette[0]),
    parseRgba(palette[1]),
    parseRgba(palette[2]),
  ]);
  paletteRef.current = [
    parseRgba(palette[0]),
    parseRgba(palette[1]),
    parseRgba(palette[2]),
  ];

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

    // Persistent state for particles / rings / smoothing
    const embers: EmberParticle[] = Array.from({ length: 42 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      vx: (Math.random() - 0.5) * 0.0014,
      vy: -(0.0008 + Math.random() * 0.0022),
      radius: 2 + Math.random() * 5.5,
      colorIdx: i % 3,
      phase: Math.random() * Math.PI * 2,
    }));

    const rings: PulseRing[] = [];
    const peakHolds = new Float32Array(64);
    let smoothBass = 0;
    let lastRingAt = 0;
    let lastDraw = 0;
    let t = 0;
    let rafId = 0;

    const getBands = (time: number): { bands: number[]; bass: number; energy: number } => {
      if (visualizerActiveRef.current) {
        return audioRef.current;
      }
      // Subtle organic fallback motion when live desktop audio is off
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

    const drawSpectrum = (
      w: number,
      h: number,
      bands: number[],
      bass: number,
      colors: [Rgb, Rgb, Rgb]
    ) => {
      const { eqStyle, eqBarCount, eqMirrored, eqPeakCaps } = useAppStore.getState();
      const count = Math.max(12, Math.min(64, eqBarCount));
      const gap = Math.max(1.5, Math.min(5, (w / count) * 0.22));
      const barW = Math.max(2, (w - gap * (count + 1)) / count);
      const maxH = eqStyle === "mirror" ? h * 0.34 : h * 0.56;
      const baseY = eqStyle === "mirror" ? h * 0.54 : h * 0.94;

      // Soft horizon glow behind spectrum
      const glow = ctx.createRadialGradient(w * 0.5, baseY, 10, w * 0.5, baseY, w * 0.55);
      glow.addColorStop(0, rgba(colors[0], 0.22 + bass * 0.32));
      glow.addColorStop(0.55, rgba(colors[1], 0.1 + bass * 0.14));
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, eqStyle === "mirror" ? h * 0.15 : h * 0.32, w, h * 0.72);

      // Compute normalized level per bar
      const levels = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const u = eqMirrored
          ? Math.abs(i - (count - 1) / 2) / Math.max(1, (count - 1) / 2)
          : i / Math.max(1, count - 1);
        const bandPos = u * 15;
        const bandIdx = Math.min(15, Math.floor(bandPos));
        const nextIdx = Math.min(15, bandIdx + 1);
        const frac = bandPos - bandIdx;
        const level = (bands[bandIdx] ?? 0) * (1 - frac) + (bands[nextIdx] ?? 0) * frac;
        levels[i] = level;

        // Smooth gravity peak-hold cap
        if (level >= peakHolds[i]) {
          peakHolds[i] = level;
        } else {
          peakHolds[i] = Math.max(level, peakHolds[i] - 0.016);
        }
      }

      if (eqStyle === "wave") {
        // Smooth filled spline curve EQ
        ctx.beginPath();
        ctx.moveTo(0, baseY);
        for (let i = 0; i < count; i++) {
          const x = gap + i * (barW + gap) + barW * 0.5;
          const y = baseY - Math.max(3, levels[i] * maxH);
          if (i === 0) {
            ctx.lineTo(x, y);
          } else {
            const prevX = gap + (i - 1) * (barW + gap) + barW * 0.5;
            const prevY = baseY - Math.max(3, levels[i - 1] * maxH);
            const midX = (prevX + x) * 0.5;
            ctx.quadraticCurveTo(prevX, prevY, midX, (prevY + y) * 0.5);
          }
        }
        ctx.lineTo(w, baseY);
        ctx.closePath();

        const grad = ctx.createLinearGradient(0, baseY - maxH, 0, baseY);
        grad.addColorStop(0, rgba(colors[0], 0.65));
        grad.addColorStop(0.55, rgba(colors[1], 0.35));
        grad.addColorStop(1, rgba(colors[2], 0.04));
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.strokeStyle = rgba(colors[0], 0.85);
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
          // Retro Hi-Fi stacked LED segments
          const segH = 4;
          const segGap = 2.5;
          const step = segH + segGap;
          const numSegs = Math.max(1, Math.floor(barH / step));
          for (let s = 0; s < numSegs; s++) {
            const segY = baseY - (s + 1) * step;
            const ratio = s / Math.max(1, Math.floor(maxH / step));
            const segColor = ratio > 0.72 ? colors[2] : ratio > 0.38 ? colors[1] : colors[0];
            ctx.fillStyle = rgba(segColor, 0.5 + ratio * 0.45);
            ctx.fillRect(x, segY, barW, segH);
          }
          if (eqPeakCaps) {
            const capY = baseY - Math.max(segH, peakHolds[i] * maxH) - 3;
            ctx.fillStyle = rgba(c, 0.92);
            ctx.fillRect(x, capY, barW, 2.5);
          }
        } else if (eqStyle === "dots") {
          // Glowing floating dot-matrix column + peak dot
          const dotR = Math.max(1.8, Math.min(barW * 0.44, 5));
          const cx = x + barW * 0.5;
          const cy = baseY - barH;
          const trailSteps = Math.max(1, Math.floor(barH / (dotR * 3.1)));
          for (let s = 0; s < trailSteps; s++) {
            const ty = baseY - (s + 0.5) * (dotR * 3.1);
            const alpha = 0.14 + (s / Math.max(1, trailSteps)) * 0.42;
            ctx.fillStyle = rgba(c, alpha);
            ctx.beginPath();
            ctx.arc(cx, ty, dotR * 0.72, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = rgba(c, 0.95);
          ctx.beginPath();
          ctx.arc(cx, cy, dotR * 1.05, 0, Math.PI * 2);
          ctx.fill();
          if (eqPeakCaps) {
            const capY = baseY - Math.max(4, peakHolds[i] * maxH) - dotR * 1.4;
            ctx.fillStyle = rgba(c, 0.55);
            ctx.beginPath();
            ctx.arc(cx, capY, dotR * 0.65, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (eqStyle === "mirror") {
          // Center-axis mirrored bars expanding upward & downward
          const radius = Math.min(barW * 0.45, 5);
          const grad = ctx.createLinearGradient(0, baseY - barH, 0, baseY + barH);
          grad.addColorStop(0, rgba(c, 0.85));
          grad.addColorStop(0.5, rgba(c, 0.35 + level * 0.35));
          grad.addColorStop(1, rgba(c, 0.85));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.roundRect(x, baseY - barH, barW, barH * 2, radius);
          ctx.fill();

          if (eqPeakCaps) {
            const capOffset = Math.max(4, peakHolds[i] * maxH) + 3;
            ctx.fillStyle = rgba(c, 0.88);
            ctx.fillRect(x, baseY - capOffset, barW, 2);
            ctx.fillRect(x, baseY + capOffset - 2, barW, 2);
          }
        } else {
          // Classic smooth gradient bars + subtle floor reflection
          const y = baseY - barH;
          const grad = ctx.createLinearGradient(0, y, 0, baseY);
          grad.addColorStop(0, rgba(c, 0.72 + level * 0.25));
          grad.addColorStop(1, rgba(c, 0.1));
          ctx.fillStyle = grad;

          const radius = Math.min(barW * 0.45, 6);
          ctx.beginPath();
          ctx.roundRect(x, y, barW, barH, [radius, radius, 1, 1]);
          ctx.fill();

          if (eqPeakCaps) {
            const capY = baseY - Math.max(4, peakHolds[i] * maxH) - 3.5;
            ctx.fillStyle = rgba(c, 0.9);
            ctx.beginPath();
            ctx.roundRect(x, capY, barW, 2.2, 2);
            ctx.fill();
          }

          ctx.fillStyle = rgba(c, 0.14 * level);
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
      time: number
    ) => {
      const mid = (bands[5] + bands[6] + bands[7] + bands[8]) / 4;
      const treble = (bands[11] + bands[12] + bands[13] + bands[14]) / 4;

      const layers = [
        { amp: 14 + bass * h * 0.22, freq: 1.6, speed: 1.4, yBase: h * 0.62, color: colors[0], alpha: 0.34 },
        { amp: 12 + mid * h * 0.19, freq: 2.3, speed: -1.9, yBase: h * 0.69, color: colors[1], alpha: 0.3 },
        { amp: 10 + treble * h * 0.17, freq: 3.1, speed: 2.5, yBase: h * 0.76, color: colors[2], alpha: 0.26 },
      ];

      const steps = 40;
      for (const layer of layers) {
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const x = u * w;
          const bIdx = Math.min(15, Math.floor(u * 15));
          const localBoost = 0.65 + (bands[bIdx] ?? 0) * 0.9;
          const envelope = Math.sin(u * Math.PI);
          const y =
            layer.yBase +
            Math.sin(u * Math.PI * 2 * layer.freq + time * layer.speed) *
              layer.amp *
              localBoost *
              (0.45 + envelope * 0.55);
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();

        const grad = ctx.createLinearGradient(0, layer.yBase - layer.amp, 0, h);
        grad.addColorStop(0, rgba(layer.color, layer.alpha + energy * 0.22));
        grad.addColorStop(1, rgba(layer.color, 0.02));
        ctx.fillStyle = grad;
        ctx.fill();

        // Crisp luminous crest line
        ctx.strokeStyle = rgba(layer.color, 0.42 + energy * 0.35);
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    };

    const drawRings = (
      w: number,
      h: number,
      bass: number,
      energy: number,
      colors: [Rgb, Rgb, Rgb],
      now: number
    ) => {
      const cx = w * 0.5;
      const cy = h * 0.5;
      const maxR = Math.hypot(cx, cy) * 1.05;

      // Spawn a new ring on bass transient or gentle periodic beat
      const delta = bass - smoothBass;
      smoothBass = smoothBass * 0.8 + bass * 0.2;
      const beatHit = delta > 0.06 && bass > 0.24 && now - lastRingAt > 190;
      const idleHit = isPlayingRef.current && now - lastRingAt > 1250;

      if ((beatHit || idleHit) && rings.length < 14) {
        lastRingAt = now;
        rings.push({
          radius: Math.min(w, h) * 0.08,
          speed: 1.8 + bass * 5.2,
          alpha: beatHit ? 0.5 + bass * 0.4 : 0.28,
          lineWidth: beatHit ? 2.5 + bass * 4.5 : 2,
          colorIdx: Math.floor(Math.random() * 3),
        });
      }

      // Central bass-reactive halo
      const haloR = Math.min(w, h) * (0.18 + bass * 0.22);
      const halo = ctx.createRadialGradient(cx, cy, 4, cx, cy, haloR);
      halo.addColorStop(0, rgba(colors[0], 0.26 + energy * 0.32));
      halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
      ctx.fill();

      for (let i = rings.length - 1; i >= 0; i--) {
        const ring = rings[i];
        ring.radius += ring.speed;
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
      time: number
    ) => {
      const speedMul = isPlayingRef.current ? 1 + bass * 3.8 : 0.3;

      for (const p of embers) {
        p.x += p.vx * speedMul + Math.sin(time * 1.1 + p.phase) * 0.0005;
        p.y += p.vy * speedMul;

        if (p.y < -0.08) {
          p.y = 1.08;
          p.x = Math.random();
        }
        if (p.x < -0.06) p.x = 1.06;
        if (p.x > 1.06) p.x = -0.06;

        const px = p.x * w;
        const py = p.y * h;
        const r = p.radius * (0.85 + bass * 1.15);
        const c = colors[p.colorIdx];
        const alpha = Math.min(0.88, 0.24 + energy * 0.55);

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

    const loop = (now: number) => {
      rafId = window.requestAnimationFrame(loop);
      if (now - lastDraw < 30) return; // ~33fps
      const dt = Math.min(0.1, (now - lastDraw) / 1000 || 0.03);
      lastDraw = now;
      t += dt;

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const { bands, bass, energy } = getBands(t);
      const colors = paletteRef.current;

      if (effect === "spectrum") {
        drawSpectrum(w, h, bands, bass, colors);
      } else if (effect === "wave") {
        drawWave(w, h, bands, bass, energy, colors, t);
      } else if (effect === "rings") {
        drawRings(w, h, bass, energy, colors, now);
      } else if (effect === "embers") {
        drawEmbers(w, h, bass, energy, colors, t);
      }
    };

    rafId = window.requestAnimationFrame(loop);
    return () => {
      window.cancelAnimationFrame(rafId);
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
