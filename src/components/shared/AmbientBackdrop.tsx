import { useEffect, useRef, useState } from "react";
import {
  subscribeAudioFrame,
  useAudioVisualizerStore,
} from "@/lib/audio/systemAudioVisualizer";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

interface AmbientBackdropProps {
  coverUrl?: string | null;
  isPlaying?: boolean;
  className?: string;
}

type Palette = [string, string, string];

const DEFAULT_PALETTE: Palette = [
  "rgba(29, 185, 84, 0.5)",
  "rgba(59, 130, 246, 0.42)",
  "rgba(168, 85, 247, 0.38)",
];

const paletteCache = new Map<string, Palette>();

function extractAlbumPalette(url: string): Promise<Palette> {
  const cached = paletteCache.get(url);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 12;
        canvas.height = 12;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return resolve(DEFAULT_PALETTE);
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

        const pal: Palette = [
          pick(0, 0, 6, 6, 0.56),
          pick(6, 0, 12, 6, 0.48),
          pick(3, 6, 12, 12, 0.45),
        ];
        paletteCache.set(url, pal);
        resolve(pal);
      } catch {
        resolve(DEFAULT_PALETTE);
      }
    };
    img.onerror = () => resolve(DEFAULT_PALETTE);
    img.src = url;
  });
}

export function AmbientBackdrop({ coverUrl, isPlaying = true, className }: AmbientBackdropProps) {
  const [palette, setPalette] = useState<Palette>(DEFAULT_PALETTE);
  const pulseOrbRef = useRef<HTMLDivElement | null>(null);
  const ambientMotion = useAppStore((s) => s.ambientMotion);
  const dynamicColors = useAppStore((s) => s.dynamicColors);
  const volumePercent = usePlayerStore((s) => s.volumePercent);
  const visualizerActive = useAudioVisualizerStore((s) => s.active);
  const volNorm = Math.max(0, Math.min(1, volumePercent / 100));
  const volNormRef = useRef(volNorm);
  volNormRef.current = volNorm;

  // Live desktop audio loopback bass-reactive orb pulse (when opt-in visualizer is active)
  useEffect(() => {
    if (!visualizerActive || !ambientMotion) return;
    return subscribeAudioFrame((frame) => {
      const el = pulseOrbRef.current;
      if (!el) return;
      const scale = 1 + frame.bass * 0.28;
      const opacity = 0.2 + frame.energy * 0.56;
      el.style.transition = "transform 75ms ease-out, opacity 90ms ease-out";
      el.style.transform = `translate3d(0,0,0) scale(${scale.toFixed(3)})`;
      el.style.opacity = opacity.toFixed(3);
    });
  }, [visualizerActive, ambientMotion]);

  useEffect(() => {
    if (!coverUrl || !dynamicColors) {
      setPalette(DEFAULT_PALETTE);
      return;
    }
    let cancelled = false;
    extractAlbumPalette(coverUrl).then((c) => {
      if (!cancelled) setPalette(c);
    });
    return () => {
      cancelled = true;
    };
  }, [coverUrl, dynamicColors]);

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
        {coverUrl && (
          <>
            <div
              className="absolute -inset-28 bg-cover bg-center opacity-50 blur-3xl saturate-150 animate-ambient-a"
              style={{
                backgroundImage: `url(${coverUrl})`,
                animationPlayState: playState,
              }}
            />
            <div
              className="absolute -inset-28 bg-cover bg-center opacity-35 blur-3xl saturate-200 mix-blend-screen animate-ambient-b"
              style={{
                backgroundImage: `url(${coverUrl})`,
                animationPlayState: playState,
              }}
            />
          </>
        )}
        <div
          className="absolute -top-1/3 -left-1/4 h-[90vmax] w-[90vmax] rounded-full animate-ambient-a"
          style={{
            background: `radial-gradient(circle, ${palette[0]} 0%, transparent 62%)`,
            animationPlayState: playState,
          }}
        />
        <div
          className="absolute -bottom-1/3 -right-1/4 h-[85vmax] w-[85vmax] rounded-full animate-ambient-b"
          style={{
            background: `radial-gradient(circle, ${palette[1]} 0%, transparent 62%)`,
            animationPlayState: playState,
          }}
        />
        <div
          className="absolute top-1/4 left-1/4 h-[75vmax] w-[75vmax] rounded-full animate-ambient-breathe"
          style={{
            background: `radial-gradient(circle, ${palette[2]} 0%, transparent 60%)`,
            animationPlayState: playState,
          }}
        />
        <div
          ref={pulseOrbRef}
          className="absolute inset-0 m-auto h-[80vmax] w-[80vmax] rounded-full opacity-25 will-change-[transform,opacity]"
          style={{ background: `radial-gradient(circle, ${palette[0]} 0%, transparent 58%)`, transform: "translate3d(0,0,0) scale(1)" }}
        />
      </div>
      <div className="absolute inset-0 bg-gradient-to-b from-background/35 via-background/50 to-background/85" />
    </div>
  );
}
