import { useEffect, useRef } from "react";
import { beatPhase, type Levels, withBeat } from "@/lib/audio/beat";
import { currentBeat } from "@/lib/audio/beatSync";
import { addFrameMeter, FrameLimiter } from "@/lib/audio/frameStats";
import { subscribeAudioFrame, useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import { useReducedMotion } from "@/lib/motion";
import { isDemoMode } from "@/lib/runtime";
import { type Colors, hexToRgb, hslToRgb, parseRgba } from "@/lib/visualizer/color";
import { createVisualizerEngine } from "@/lib/visualizer/engine";
import { type BackgroundEffect, useAppStore } from "@/store/appStore";

interface BackdropVisualizerCanvasProps {
  effect: Exclude<BackgroundEffect, "aurora">;
  palette: [string, string, string];
  isPlaying: boolean;
  /** Fewer frames and pixels, for slow devices. */
  light?: boolean;
  /** Plays a made-up beat while there's no real sound, to show how it moves. */
  sample?: boolean;
}

const SAMPLE_BEAT = { bpm: 112, beatAt: 0 };
const QUIET: Levels = { bands: new Array(16).fill(0), bass: 0, energy: 0 };
/** The shortest side has at least this many pixels, so small windows aren't blurry. */
const MIN_SIDE = 180;
/** About as many as behind the player on a usual screen, so lines in the small preview are as thin as they will be there. */
const SAMPLE_SIDE = 480;
/** After the music stops, it moves on this long and slows to a stop at the end. Then nothing is drawn. */
const SETTLE_MS = 4000;
const SLOWS_FOR_MS = 1800;

/** What changes the picture. Other settings don't wake it while the music is paused. */
const LOOK = [
  "visualizerOptions", "customVisualizers", "activeCustomVisualizerId", "activeAccentHex", "visualizerFps", "beatSync",
  "eqStyle", "eqBarCount", "eqMirrored", "eqPeakCaps",
] as const;

/** Moves gently while the real sound isn't known. */
function madeUpLevels(time: number, isPlaying: boolean): Levels {
  if (!isPlaying) return { bands: new Array(16).fill(0.04), bass: 0.04, energy: 0.04 };
  const bands = Array.from({ length: 16 }, (_, i) =>
    Math.max(0.04, 0.14 + Math.sin(time * 2.1 + i * 0.55) * 0.07 + Math.cos(time * 1.3 - i * 0.35) * 0.05)
  );
  return { bands, bass: 0.18 + Math.sin(time * 2.4) * 0.09, energy: 0.16 };
}

/** Like a song with a steady drum. */
function sampleLevels(now: number, phase: number): Levels {
  const time = now / 1000;
  const bands = Array.from({ length: 16 }, (_, i) =>
    Math.max(0.05, (0.62 - i * 0.022) * (0.7 + 0.3 * Math.sin(time * (1.7 + i * 0.31) + i * 1.9)))
  );
  return withBeat({ bands, bass: 0.72, energy: 0.42 }, phase);
}

export function BackdropVisualizerCanvas({ effect, palette, isPlaying, light = false, sample = false }: BackdropVisualizerCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const visualizerActive = useAudioVisualizerStore((s) => s.active);
  const reducedMotion = useReducedMotion();

  const targetPalette = palette.map(parseRgba) as Colors;
  const latest = useRef({ effect, targetPalette, isPlaying, visualizerActive, reducedMotion });
  latest.current = { effect, targetPalette, isPlaying, visualizerActive, reducedMotion };
  const shownColorsRef = useRef<Colors | null>(null);
  const audioRef = useRef(QUIET);
  const wakeRef = useRef<() => void>(() => {});

  useEffect(() => {
    audioRef.current = QUIET;
    if (!visualizerActive) return;
    return subscribeAudioFrame((frame) => {
      audioRef.current = frame;
      // Some apps play without saying so. The demo's made-up sound never stops.
      if (frame.energy > 0.03 && !isDemoMode()) wakeRef.current();
    });
  }, [visualizerActive]);

  const colors = palette.join();
  useEffect(() => wakeRef.current(), [effect, colors, isPlaying, visualizerActive, reducedMotion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const engine = canvas && createVisualizerEngine(canvas);
    if (!canvas || !engine) return;

    // Half the pixels look just as good behind the player and need far less power
    const resize = () => {
      const { clientWidth: width = 0, clientHeight: height = 0 } = canvas.parentElement ?? {};
      if (!width || !height) return;
      const shortest = Math.min(width, height);
      const usual = light ? Math.min(0.5, 640 / Math.max(width, height)) : 0.5;
      const scale = Math.max(usual, sample ? SAMPLE_SIDE / shortest : Math.min(1, MIN_SIDE / shortest));
      const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
      if (canvas.width !== w || canvas.height !== h) {
        [canvas.width, canvas.height] = [w, h];
        // A new size clears it
        wakeRef.current();
      }
    };
    resize();
    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    const limiter = new FrameLimiter();
    const frames = addFrameMeter();
    let lastDraw = 0;
    let time = 0;
    let rafId = 0;
    let settledAt = performance.now() + SETTLE_MS;
    /** Runs slower than the real time while it settles, so nothing stops with a jolt. */
    let clock = performance.now();

    const pickTargetColors = (): Colors => {
      const { visualizerOptions: options, activeAccentHex } = useAppStore.getState();
      if (options.colorMode === "rainbow") return [0, 115, 230].map((step) => hslToRgb(time * 32 + step, 0.85, 0.58)) as Colors;
      if (options.colorMode === "custom") return options.customColors.map(hexToRgb) as Colors;
      if (options.colorMode === "accent") {
        const [r, g, b] = hexToRgb(activeAccentHex);
        return [
          [r, g, b],
          [Math.min(255, r + 45), Math.min(255, g + 25), Math.min(255, b + 55)],
          [Math.max(0, r - 35), Math.min(255, g + 40), Math.min(255, b + 35)],
        ];
      }
      return latest.current.targetPalette;
    };

    const draw = (now: number) => {
      const store = useAppStore.getState();
      const pace = moves() ? 1 : Math.min(1, Math.max(0.02, (settledAt - now) / SLOWS_FOR_MS));
      const dt = Math.min(0.1, (now - lastDraw) / 1000 || 0.03) * pace;
      lastDraw = now;
      clock += dt * 1000;
      time += dt * store.visualizerOptions.speed;

      // Smoothly glide all 3 visualizer colors across tracks, Looks, Modes, and color modes
      const targetColors = pickTargetColors();
      if (!shownColorsRef.current || latest.current.reducedMotion) {
        shownColorsRef.current = targetColors.map((c) => [...c]) as Colors;
      } else {
        const part = Math.min(1, dt * 4.5);
        shownColorsRef.current = shownColorsRef.current.map((color, c) =>
          color.map((v, i) => v + (targetColors[c][i] - v) * part)
        ) as Colors;
      }

      const activeEffect = latest.current.effect;
      const show = activeEffect === "custom" ? store.customVisualizers.find((v) => v.id === store.activeCustomVisualizerId) ?? store.customVisualizers[0] : activeEffect;
      if (!show) return;
      const listening = latest.current.visualizerActive;
      const playSample = sample && !listening;
      const beat = playSample ? SAMPLE_BEAT : store.beatSync && listening ? currentBeat() : null;
      const phase = beat && beatPhase(beat, now);
      const heard = listening ? audioRef.current : madeUpLevels(time, latest.current.isPlaying);
      engine.draw({
        now: clock,
        show,
        options: store.visualizerOptions,
        spectrum: { style: store.eqStyle, count: store.eqBarCount, mirrored: store.eqMirrored, peaks: store.eqPeakCaps },
        levels: phase === null ? heard : playSample ? sampleLevels(now, phase) : withBeat(heard, phase),
        colors: shownColorsRef.current,
        playing: latest.current.isPlaying || playSample,
        phase,
        light,
        reducedMotion: latest.current.reducedMotion,
      });
    };

    const moves = () => sample || latest.current.isPlaying;
    const loop = (now: number) => {
      rafId = 0;
      if (document.hidden || (!moves() && now > settledAt)) return;
      rafId = window.requestAnimationFrame(loop);
      if (!limiter.due(now, light ? "15" : useAppStore.getState().visualizerFps)) return;
      const startedAt = performance.now();
      draw(now);
      frames.meter.add(now, performance.now() - startedAt, canvas.width, canvas.height);
    };
    const wake = () => {
      settledAt = performance.now() + SETTLE_MS;
      if (rafId || document.hidden) return;
      lastDraw = performance.now() - 30;
      rafId = window.requestAnimationFrame(loop);
    };
    wakeRef.current = wake;
    wake();
    document.addEventListener("visibilitychange", wake);
    // Its settings can change while the music is paused
    const unsubscribe = useAppStore.subscribe((now, before) => LOOK.some((key) => now[key] !== before[key]) && wake());
    return () => {
      wakeRef.current = () => {};
      document.removeEventListener("visibilitychange", wake);
      unsubscribe();
      window.cancelAnimationFrame(rafId);
      frames.remove();
      ro.disconnect();
    };
  }, [light, sample]);

  return <canvas ref={canvasRef} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />;
}
