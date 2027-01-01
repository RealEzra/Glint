import { type CSSProperties, useEffect, useRef, useState } from "react";
import { BackdropVisualizerCanvas } from "@/components/shared/BackdropVisualizerCanvas";
import {
  subscribeAudioFrame,
  useAudioVisualizerStore,
} from "@/lib/audio/systemAudioVisualizer";
import { TRANSITION_EVENT, type TransitionDetail } from "@/lib/local/transitions";
import { FadeSwap } from "@/components/shared/FadeSwap";
import { blurPixels } from "@/lib/theme/blur";
import { type CoverPalette, coverPalette, knownPalette, oklchToRgb } from "@/lib/theme/palette";
import { cn } from "@/lib/utils";
import { useMusicPulse } from "@/hooks/useMusicPulse";
import { useReducedMotion } from "@/lib/motion";
import { type BackgroundEffect, useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

interface AmbientBackdropProps {
  coverUrl?: string | null;
  isPlaying?: boolean;
  className?: string;
  /** Shows this visualizer instead of the chosen one. */
  effect?: BackgroundEffect;
  /** For slow devices: the background stands still and the visualizer draws less. */
  light?: boolean;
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

/** Blurs the cover once onto a tiny canvas, so the GPU never has to blur the whole screen. */
function blurCover(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 64;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(null);
        ctx.drawImage(img, -8, -8, 80, 80);
        const pixels = ctx.getImageData(0, 0, 64, 64);
        blurPixels(pixels.data, 64, 64, 1.65);
        ctx.putImageData(pixels, 0, 0);
        resolve(canvas.toDataURL("image/jpeg", 0.72));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

const GLOW = [0.56, 0.48, 0.45];
const MAX_CACHED = 60;

const glows = ({ colors }: CoverPalette) => colors.map((color, i) => `rgba(${oklchToRgb(color).join(", ")}, ${GLOW[i]})`) as Palette;

/** What can be shown of a cover right away. A backdrop that opens starts with it, instead of fading from other colors. */
function visualsNow(url: string | null | undefined): AlbumVisuals {
  if (!url) return DEFAULT_VISUALS;
  const found = knownPalette(url);
  return visualsCache.get(url) ?? (found ? { palette: glows(found), blurredUrl: null } : DEFAULT_VISUALS);
}

/** A cover often comes a moment after its song. */
const COVER_WAIT_MS = 400;

/** Follows the cover, and only falls back to the standard colors when there really is none. */
function useAlbumVisuals(coverUrl: string | null | undefined): AlbumVisuals {
  const [visuals, setVisuals] = useState(() => visualsNow(coverUrl));
  useEffect(() => {
    if (!coverUrl) {
      const timer = window.setTimeout(() => setVisuals(DEFAULT_VISUALS), COVER_WAIT_MS);
      return () => window.clearTimeout(timer);
    }
    let current = true;
    void extractAlbumVisuals(coverUrl).then((v) => current && setVisuals(v));
    return () => {
      current = false;
    };
  }, [coverUrl]);
  return visuals;
}

async function extractAlbumVisuals(url: string): Promise<AlbumVisuals> {
  const cached = visualsCache.get(url);
  if (cached) return cached;
  const [found, blurredUrl] = await Promise.all([coverPalette(url), blurCover(url)]);
  if (!found) return DEFAULT_VISUALS;
  const palette = glows(found);
  if (visualsCache.size >= MAX_CACHED) visualsCache.delete(visualsCache.keys().next().value!);
  const visuals = { palette, blurredUrl };
  visualsCache.set(url, visuals);
  return visuals;
}

/** Gets the next song's colors ready, so they don't arrive late. */
export function preloadAlbumVisuals(url: string) {
  void extractAlbumVisuals(url);
}

/** The three colors visualizers take from a cover. */
export function useAlbumPalette(coverUrl?: string | null): Palette {
  return useAlbumVisuals(coverUrl).palette;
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

/** Goes along with how one song turns into the next: a sweep dims the background, static puts grain over it. */
function TransitionVeil() {
  const dim = useRef<HTMLDivElement | null>(null);
  const grain = useRef<HTMLDivElement | null>(null);
  const still = useAppStore((s) => !s.ambientMotion || s.animationPreset === "minimal");
  const reducedMotion = useReducedMotion();
  useEffect(() => {
    if (still || reducedMotion) return;
    let playing: Animation | undefined;
    const onTransition = (e: Event) => {
      const { style, ms, phase } = (e as CustomEvent<TransitionDetail>).detail;
      playing?.cancel();
      if (phase === "end") return;
      if (style === "sweep") {
        playing = dim.current?.animate?.({ opacity: [0, 0.5, 0] }, { duration: ms, easing: "ease-in-out" });
      } else if (style === "static") {
        // It comes and goes slowly, about once a second. Anything near three times a second could be harmful.
        const opacity = ms > 1500 ? [0, 0.3, 0.08, 0.22, 0] : [0, 0.3, 0];
        playing = grain.current?.animate?.({ opacity }, { duration: ms, easing: "ease-in-out" });
      }
    };
    window.addEventListener(TRANSITION_EVENT, onTransition);
    return () => {
      window.removeEventListener(TRANSITION_EVENT, onTransition);
      playing?.cancel();
    };
  }, [still, reducedMotion]);
  return (
    <>
      <div ref={dim} className="absolute inset-0 bg-background opacity-0" />
      <div ref={grain} className="backdrop-grain absolute inset-0 opacity-0" />
    </>
  );
}

const ON_ANDROID = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
/** Phones fade between two finished pictures, because drawing gradients this large again for every frame is too much for them. */
const FADES_COLORS = ON_ANDROID;

const aurora = (a: string, b: string, c: string) =>
  `radial-gradient(circle at 22% 24%, ${a} 0%, transparent 52%), radial-gradient(circle at 78% 76%, ${b} 0%, transparent 52%), radial-gradient(circle at 54% 48%, ${c} 0%, transparent 50%)`;

export function AmbientBackdrop({ coverUrl, isPlaying = true, className, effect, light = false }: AmbientBackdropProps) {
  const dynamicColors = useAppStore((s) => s.dynamicColors);
  const visuals = useAlbumVisuals(dynamicColors ? coverUrl : null);
  const [first] = useState(visuals.palette);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const currentPaletteRef = useRef<[RgbaColor, RgbaColor, RgbaColor]>([
    parseRgbaStr(first[0]),
    parseRgbaStr(first[1]),
    parseRgbaStr(first[2]),
  ]);
  const pulseOrbRef = useRef<HTMLDivElement | null>(null);
  const reactiveStageRef = useRef<HTMLDivElement | null>(null);
  const reducedMotion = useReducedMotion();
  const ambientMotion = useAppStore((s) => s.ambientMotion) && !reducedMotion;
  const chosenEffect = useAppStore((s) => s.backgroundEffect);
  const backgroundEffect = effect ?? chosenEffect;
  const wantsVisualizer = ambientMotion && backgroundEffect !== "aurora";
  const [lastVisualizerEffect, setLastVisualizerEffect] = useState<Exclude<BackgroundEffect, "aurora"> | null>(() =>
    backgroundEffect !== "aurora" ? backgroundEffect : null
  );
  const [vizMounted, setVizMounted] = useState<boolean>(() => wantsVisualizer);
  const [vizVisible, setVizVisible] = useState<boolean>(() => wantsVisualizer);

  useEffect(() => {
    if (backgroundEffect !== "aurora") {
      setLastVisualizerEffect(backgroundEffect);
    }
    if (wantsVisualizer) {
      setVizMounted(true);
    }
  }, [backgroundEffect, wantsVisualizer]);

  useEffect(() => {
    if (!vizMounted) return;
    if (wantsVisualizer) {
      if (reducedMotion) {
        setVizVisible(true);
        return;
      }
      const raf = window.requestAnimationFrame(() => setVizVisible(true));
      return () => window.cancelAnimationFrame(raf);
    }
    setVizVisible(false);
    if (reducedMotion) {
      setVizMounted(false);
      return;
    }
    const timer = window.setTimeout(() => setVizMounted(false), 450);
    return () => window.clearTimeout(timer);
  }, [vizMounted, wantsVisualizer, reducedMotion]);
  const volumePercent = usePlayerStore((s) => s.volumePercent);
  const visualizerActive = useAudioVisualizerStore((s) => s.active);
  const volNorm = Math.max(0, Math.min(1, volumePercent / 100));
  const volNormRef = useRef(volNorm);
  volNormRef.current = volNorm;

  const moodRef = useRef<HTMLDivElement | null>(null);
  useMusicPulse(moodRef, isPlaying && !light);

  // Live desktop audio loopback bass-reactive bloom & pulse (when opt-in visualizer is active)
  useEffect(() => {
    if (!visualizerActive || !ambientMotion || !isPlaying || light) return;
    const orb = pulseOrbRef.current;
    const stage = reactiveStageRef.current;
    // A phone would redraw its whole screen at every refresh for these
    if (orb) orb.style.transition = ON_ANDROID ? "none" : "transform 65ms ease-out, opacity 80ms ease-out";
    if (stage) stage.style.transition = ON_ANDROID ? "none" : "transform 80ms ease-out";
    const off = subscribeAudioFrame((frame) => {
      if (document.hidden) return;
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
    return () => {
      off();
      // Settles back instead of staying as large as the last beat left it
      for (const el of [orb, stage]) {
        if (!el) continue;
        el.style.transition = "transform 500ms ease-out, opacity 500ms ease-out";
        el.style.transform = "translate3d(0,0,0) scale(1)";
        el.style.opacity = "";
      }
    };
  }, [visualizerActive, ambientMotion, isPlaying, light]);

  // Smoothly interpolate the 3 ambient aurora colors directly via CSS custom properties (zero React re-renders)
  useEffect(() => {
    const target: [RgbaColor, RgbaColor, RgbaColor] = [
      parseRgbaStr(visuals.palette[0]),
      parseRgbaStr(visuals.palette[1]),
      parseRgbaStr(visuals.palette[2]),
    ];

    const writePaletteVars = (c: [RgbaColor, RgbaColor, RgbaColor]) => {
      const el = backdropRef.current;
      if (!el) return;
      el.style.setProperty("--aurora-0", formatRgba(c[0]));
      el.style.setProperty("--aurora-1", formatRgba(c[1]));
      el.style.setProperty("--aurora-2", formatRgba(c[2]));
    };

    if (reducedMotion || FADES_COLORS) {
      currentPaletteRef.current = target;
      writePaletteVars(target);
      return;
    }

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
      writePaletteVars(next);
      if (raw < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [visuals.palette, reducedMotion]);

  useEffect(() => {
    // While Glint hears the music, the glow follows that instead
    if (!isPlaying || !ambientMotion || visualizerActive) return;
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
  }, [isPlaying, ambientMotion, visualizerActive]);

  const playState = isPlaying && ambientMotion && !light ? "running" : "paused";
  // Volume-reactive gradient energy via pure GPU opacity + scale (never mutates animationDuration so keyframes & backdrop-filter never glitch)
  const energyOpacity = (isPlaying ? 0.42 + volNorm * 0.58 : 0.28 + volNorm * 0.26).toFixed(3);
  const energyScale = (isPlaying ? 0.92 + volNorm * 0.16 : 0.9 + volNorm * 0.05).toFixed(3);

  const { palette } = visuals;
  // Only for the first frame. After that the effect above writes them.
  const [firstColors] = useState(() => ({ "--aurora-0": first[0], "--aurora-1": first[1], "--aurora-2": first[2] }) as CSSProperties);

  return (
    <div
      ref={backdropRef}
      aria-hidden
      style={firstColors}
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
          <FadeSwap id={visuals.blurredUrl ?? ""} ms={900} className="absolute -inset-24 opacity-60" layerClassName="absolute inset-0">
            {visuals.blurredUrl && (
              <div
                className="absolute inset-0 bg-cover bg-center animate-ambient-a"
                style={{ backgroundImage: `url(${visuals.blurredUrl})`, animationPlayState: playState }}
              />
            )}
          </FadeSwap>
          <div className="absolute -inset-24 animate-ambient-b" style={{ animationPlayState: playState }}>
            {FADES_COLORS ? (
              <FadeSwap id={palette.join()} ms={900} className="absolute inset-0" layerClassName="absolute inset-0">
                <div className="absolute inset-0" style={{ background: aurora(...palette) }} />
              </FadeSwap>
            ) : (
              <div className="absolute inset-0" style={{ background: aurora("var(--aurora-0)", "var(--aurora-1)", "var(--aurora-2)") }} />
            )}
          </div>
          <div
            ref={pulseOrbRef}
            className="absolute inset-0 m-auto h-[64vmax] w-[64vmax] rounded-full opacity-25 will-change-[transform,opacity]"
            style={{
              background: "radial-gradient(circle, var(--aurora-0) 0%, transparent 58%)",
              transform: "translate3d(0,0,0) scale(1)",
            }}
          />
        </div>
      </div>
      {/* Fills with light in the big parts of a song */}
      <div ref={moodRef} className="absolute inset-0">
        <div className="backdrop-bloom absolute inset-0" />
      </div>
      <div className="backdrop-veil absolute inset-0" />
      {vizMounted && lastVisualizerEffect && (
        <div
          className={cn(
            "pointer-events-none absolute inset-0 transition-opacity duration-[400ms] ease-out",
            vizVisible ? "opacity-100" : "opacity-0"
          )}
          style={{ transform: "translate3d(0, 0, 0)" }}
        >
          <BackdropVisualizerCanvas
            effect={lastVisualizerEffect}
            palette={palette}
            isPlaying={isPlaying}
            light={light}
          />
        </div>
      )}
      {!light && <TransitionVeil />}
    </div>
  );
}
