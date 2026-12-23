import { useEffect, useRef, useState } from "react";
import { BackdropVisualizerCanvas } from "@/components/shared/BackdropVisualizerCanvas";
import {
  subscribeAudioFrame,
  useAudioVisualizerStore,
} from "@/lib/audio/systemAudioVisualizer";
import { cn } from "@/lib/utils";
import { useReducedMotion } from "@/lib/motion";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

interface AmbientBackdropProps {
  coverUrl?: string | null;
  isPlaying?: boolean;
  className?: string;
}

type Palette = [string, string, string];

interface AlbumVisuals {
  palette: Palette;
  blurredUrl: string | null;
}

const DEFAULT_PALETTE: Palette = [
  "rgba(29, 185, 84, 0.5)",
  "rgba(59, 130, 246, 0.42)",
  "rgba(168, 85, 247, 0.38)",
];

const DEFAULT_VISUALS: AlbumVisuals = {
  palette: DEFAULT_PALETTE,
  blurredUrl: null,
};

const visualsCache = new Map<string, AlbumVisuals>();

function extractAlbumVisuals(url: string): Promise<AlbumVisuals> {
  const cached = visualsCache.get(url);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const sampleCanvas = document.createElement("canvas");
        sampleCanvas.width = 12;
        sampleCanvas.height = 12;
        const ctx = sampleCanvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return resolve(DEFAULT_VISUALS);
        ctx.drawImage(img, 0, 0, 12, 12);
        const data = ctx.getImageData(0, 0, 12, 12).data;

        const pick = (x0: number, y0: number, x1: number, y1: number, alpha: number) => {
          let r = 0, g = 0, b = 0, n = 0;
          for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
              const i = (y * 12 + x) * 4;
              r += data[i];
              g += data[i + 1];
              b += data[i + 2];
              n++;
            }
          }
          if (!n) return `rgba(29,185,84,${alpha})`;
          return `rgba(${Math.min(255, Math.round((r / n) * 1.2))}, ${Math.min(255, Math.round((g / n) * 1.2))}, ${Math.min(255, Math.round((b / n) * 1.2))}, ${alpha})`;
        };

        const palette: Palette = [
          pick(0, 0, 6, 6, 0.56),
          pick(6, 0, 12, 6, 0.48),
          pick(3, 6, 12, 12, 0.45),
        ];

        // Pre-blur album art once onto a tiny offscreen canvas so the GPU never runs live full-screen blur passes
        let blurredUrl: string | null = null;
        try {
          const blurCanvas = document.createElement("canvas");
          blurCanvas.width = 64;
          blurCanvas.height = 64;
          const bCtx = blurCanvas.getContext("2d");
          if (bCtx) {
            bCtx.filter = "blur(6px) saturate(165%)";
            bCtx.drawImage(img, -8, -8, 80, 80);
            blurredUrl = blurCanvas.toDataURL("image/jpeg", 0.72);
          }
        } catch {
          blurredUrl = null;
        }

        const result: AlbumVisuals = { palette, blurredUrl };
        visualsCache.set(url, result);
        resolve(result);
      } catch {
        resolve(DEFAULT_VISUALS);
      }
    };
    img.onerror = () => resolve(DEFAULT_VISUALS);
    img.src = url;
  });
}

interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseRgbaStr(str: string): RgbaColor {
  const m = str.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/);
  if (!m) return { r: 29, g: 185, b: 84, a: 0.5 };
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] !== undefined ? Number(m[4]) : 1 };
}

function formatRgba(c: RgbaColor): string {
  return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${c.a.toFixed(3)})`;
}

export function AmbientBackdrop({ coverUrl, isPlaying = true, className }: AmbientBackdropProps) {
  const [visuals, setVisuals] = useState<AlbumVisuals>(DEFAULT_VISUALS);
  const [smoothPalette, setSmoothPalette] = useState<Palette>(DEFAULT_PALETTE);
  const [prevBlurredUrl, setPrevBlurredUrl] = useState<string | null>(null);
  const [blurFadingIn, setBlurFadingIn] = useState(false);
  const currentPaletteRef = useRef<[RgbaColor, RgbaColor, RgbaColor]>([
    parseRgbaStr(DEFAULT_PALETTE[0]),
    parseRgbaStr(DEFAULT_PALETTE[1]),
    parseRgbaStr(DEFAULT_PALETTE[2]),
  ]);
  const lastBlurRef = useRef<string | null>(null);
  const pulseOrbRef = useRef<HTMLDivElement | null>(null);
  const reactiveStageRef = useRef<HTMLDivElement | null>(null);
  const reducedMotion = useReducedMotion();
  const ambientMotion = useAppStore((s) => s.ambientMotion) && !reducedMotion;
  const dynamicColors = useAppStore((s) => s.dynamicColors);
  const backgroundEffect = useAppStore((s) => s.backgroundEffect);
  const volumePercent = usePlayerStore((s) => s.volumePercent);
  const visualizerActive = useAudioVisualizerStore((s) => s.active);
  const volNorm = Math.max(0, Math.min(1, volumePercent / 100));
  const volNormRef = useRef(volNorm);
  volNormRef.current = volNorm;

  // Live desktop audio loopback bass-reactive bloom & pulse (when opt-in visualizer is active)
  useEffect(() => {
    if (!visualizerActive || !ambientMotion) {
      if (reactiveStageRef.current) {
        reactiveStageRef.current.style.transform = "";
      }
      return;
    }
    const orb = pulseOrbRef.current;
    if (orb) {
      orb.style.transition = "transform 65ms ease-out, opacity 80ms ease-out";
    }
    const stage = reactiveStageRef.current;
    if (stage) {
      stage.style.transition = "transform 80ms ease-out";
    }
    return subscribeAudioFrame((frame) => {
      const target = pulseOrbRef.current;
      if (target) {
        const scale = 1 + frame.bass * 0.42;
        const opacity = 0.24 + frame.energy * 0.66;
        target.style.transform = `translate3d(0,0,0) scale(${scale.toFixed(3)})`;
        target.style.opacity = opacity.toFixed(3);
      }
      const stageEl = reactiveStageRef.current;
      if (stageEl) {
        const stageScale = 1 + frame.bass * 0.065;
        stageEl.style.transform = `translate3d(0,0,0) scale(${stageScale.toFixed(3)})`;
      }
    });
  }, [visualizerActive, ambientMotion]);

  useEffect(() => {
    if (!coverUrl || !dynamicColors) {
      setVisuals(DEFAULT_VISUALS);
      return;
    }
    let cancelled = false;
    extractAlbumVisuals(coverUrl).then((v) => {
      if (!cancelled) setVisuals(v);
    });
    return () => {
      cancelled = true;
    };
  }, [coverUrl, dynamicColors]);

  // Smoothly crossfade blurred album backdrop between songs
  useEffect(() => {
    const nextUrl = visuals.blurredUrl;
    if (nextUrl === lastBlurRef.current) return;
    setPrevBlurredUrl(lastBlurRef.current);
    lastBlurRef.current = nextUrl;
    setBlurFadingIn(true);
    const raf = window.requestAnimationFrame(() => {
      setBlurFadingIn(false);
    });
    const clearTimer = window.setTimeout(() => {
      setPrevBlurredUrl(null);
    }, 950);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(clearTimer);
    };
  }, [visuals.blurredUrl]);

  // Smoothly interpolate the 3 ambient aurora colors over 900ms on track changes
  useEffect(() => {
    const target: [RgbaColor, RgbaColor, RgbaColor] = [
      parseRgbaStr(visuals.palette[0]),
      parseRgbaStr(visuals.palette[1]),
      parseRgbaStr(visuals.palette[2]),
    ];
    const start: [RgbaColor, RgbaColor, RgbaColor] = [
      { ...currentPaletteRef.current[0] },
      { ...currentPaletteRef.current[1] },
      { ...currentPaletteRef.current[2] },
    ];
    const startAt = performance.now();
    const durationMs = 900;
    let rafId = 0;

    const tick = (now: number) => {
      const raw = Math.min(1, (now - startAt) / durationMs);
      const t = 1 - Math.pow(1 - raw, 3);
      const next: [RgbaColor, RgbaColor, RgbaColor] = [0, 1, 2].map((i) => ({
        r: start[i].r + (target[i].r - start[i].r) * t,
        g: start[i].g + (target[i].g - start[i].g) * t,
        b: start[i].b + (target[i].b - start[i].b) * t,
        a: start[i].a + (target[i].a - start[i].a) * t,
      })) as [RgbaColor, RgbaColor, RgbaColor];
      currentPaletteRef.current = next;
      setSmoothPalette([formatRgba(next[0]), formatRgba(next[1]), formatRgba(next[2])]);
      if (raw < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [visuals.palette]);

  useEffect(() => {
    if (!isPlaying || !ambientMotion) return;
    let resetTimer = 0;
    const onPulse = (e: Event) => {
      const el = pulseOrbRef.current;
      if (!el) return;
      const cadenceMs = (e as CustomEvent<{ cadenceMs?: number }>).detail?.cadenceMs ?? 2500;
      const v = volNormRef.current;
      const baseIntensity = cadenceMs < 2000 ? 1.16 : 1.09;
      const intensity = 1 + (baseIntensity - 1) * (0.35 + v * 0.95);
      const peakOpacity = (0.28 + v * 0.44).toFixed(2);
      el.style.transition = "transform 260ms cubic-bezier(0.22,1,0.36,1), opacity 260ms ease-out";
      el.style.transform = `translate3d(0,0,0) scale(${intensity.toFixed(3)})`;
      el.style.opacity = peakOpacity;
      window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => {
        if (!pulseOrbRef.current) return;
        const decay = Math.min(1800, Math.max(500, Math.round(cadenceMs * 0.55)));
        pulseOrbRef.current.style.transition = `transform ${decay}ms ease-in-out, opacity ${decay}ms ease-in-out`;
        pulseOrbRef.current.style.transform = "translate3d(0,0,0) scale(1)";
        pulseOrbRef.current.style.opacity = (0.14 + v * 0.22).toFixed(2);
      }, 260);
    };
    window.addEventListener("glint:lyric-pulse", onPulse);
    return () => {
      window.removeEventListener("glint:lyric-pulse", onPulse);
      window.clearTimeout(resetTimer);
    };
  }, [isPlaying, ambientMotion]);

  const playState = isPlaying && ambientMotion ? "running" : "paused";
  // Volume-reactive gradient energy via pure GPU opacity + scale (never mutates animationDuration so keyframes & backdrop-filter never glitch)
  const energyOpacity = (isPlaying ? 0.42 + volNorm * 0.58 : 0.28 + volNorm * 0.26).toFixed(3);
  const energyScale = (isPlaying ? 0.92 + volNorm * 0.16 : 0.9 + volNorm * 0.05).toFixed(3);

  const { blurredUrl } = visuals;
  const palette = smoothPalette;

  return (
    <div
      aria-hidden
      className={cn("pointer-events-none absolute inset-0 overflow-hidden select-none [contain:strict]", className)}
    >
      <div
        className="absolute inset-0 transition-[transform,opacity] duration-300 ease-out will-change-[transform,opacity]"
        style={{
          opacity: energyOpacity,
          transform: `translate3d(0, 0, 0) scale(${energyScale})`,
        }}
      >
        <div ref={reactiveStageRef} className="absolute inset-0 will-change-transform">
          {prevBlurredUrl && (
            <div
              className="absolute -inset-24 bg-cover bg-center opacity-60 animate-ambient-a"
              style={{
                backgroundImage: `url(${prevBlurredUrl})`,
                animationPlayState: playState,
              }}
            />
          )}
          {blurredUrl && (
            <div
              className="absolute -inset-24 bg-cover bg-center animate-ambient-a transition-opacity duration-[900ms] ease-in-out"
              style={{
                backgroundImage: `url(${blurredUrl})`,
                opacity: blurFadingIn ? 0 : 0.6,
                animationPlayState: playState,
              }}
            />
          )}
          <div
            className="absolute -inset-24 animate-ambient-b"
            style={{
              background: `radial-gradient(circle at 22% 24%, ${palette[0]} 0%, transparent 52%), radial-gradient(circle at 78% 76%, ${palette[1]} 0%, transparent 52%), radial-gradient(circle at 54% 48%, ${palette[2]} 0%, transparent 50%)`,
              animationPlayState: playState,
            }}
          />
          <div
            ref={pulseOrbRef}
            className="absolute inset-0 m-auto h-[64vmax] w-[64vmax] rounded-full opacity-25 will-change-[transform,opacity]"
            style={{
              background: `radial-gradient(circle, ${palette[0]} 0%, transparent 58%)`,
              transform: "translate3d(0,0,0) scale(1)",
            }}
          />
        </div>
      </div>
      <div className="absolute inset-0 bg-gradient-to-b from-background/35 via-background/50 to-background/85" />
      {ambientMotion && backgroundEffect !== "aurora" && (
        <BackdropVisualizerCanvas
          effect={backgroundEffect}
          palette={palette}
          isPlaying={isPlaying}
        />
      )}
    </div>
  );
}
