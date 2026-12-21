import { useEffect, useRef } from "react";
import { AudioWaveform, Check, Moon, Palette, Sun, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import { cn } from "@/lib/utils";
import {
  ACCENT_PRESETS,
  BACKGROUND_EFFECT_OPTIONS,
  EQ_PRESETS,
  UI_STYLE_OPTIONS,
  type AnimationPreset,
  type CoverShape,
  type EqPreset,
  type EqStyle,
  type IdleIndicator,
  type VisualizerColorMode,
  useAppStore,
} from "@/store/appStore";

interface PlayerThemePanelProps {
  open: boolean;
  onClose: () => void;
  placement?: "bottom-right" | "top-right";
}

export function PlayerThemePanel({
  open,
  onClose,
  placement = "bottom-right",
}: PlayerThemePanelProps) {
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const uiStyle = useAppStore((s) => s.uiStyle);
  const setUiStyle = useAppStore((s) => s.setUiStyle);
  const accent = useAppStore((s) => s.accent);
  const setAccent = useAppStore((s) => s.setAccent);
  const dynamicColors = useAppStore((s) => s.dynamicColors);
  const setDynamicColors = useAppStore((s) => s.setDynamicColors);
  const adaptiveControls = useAppStore((s) => s.adaptiveControls);
  const setAdaptiveControls = useAppStore((s) => s.setAdaptiveControls);
  const coverShape = useAppStore((s) => s.coverShape);
  const setCoverShape = useAppStore((s) => s.setCoverShape);
  const widgetLayout = useAppStore((s) => s.widgetLayout);
  const setWidgetLayout = useAppStore((s) => s.setWidgetLayout);
  const backgroundEffect = useAppStore((s) => s.backgroundEffect);
  const setBackgroundEffect = useAppStore((s) => s.setBackgroundEffect);
  const visualizerOptions = useAppStore((s) => s.visualizerOptions);
  const setVisualizerOptions = useAppStore((s) => s.setVisualizerOptions);
  const customVisualizers = useAppStore((s) => s.customVisualizers);
  const activeCustomVisualizerId = useAppStore((s) => s.activeCustomVisualizerId);
  const setActiveCustomVisualizerId = useAppStore((s) => s.setActiveCustomVisualizerId);
  const customTheme = useAppStore((s) => s.customTheme);
  const setCustomTheme = useAppStore((s) => s.setCustomTheme);
  const eqStyle = useAppStore((s) => s.eqStyle);
  const setEqStyle = useAppStore((s) => s.setEqStyle);
  const eqPreset = useAppStore((s) => s.eqPreset);
  const setEqPreset = useAppStore((s) => s.setEqPreset);
  const eqBarCount = useAppStore((s) => s.eqBarCount);
  const setEqBarCount = useAppStore((s) => s.setEqBarCount);
  const eqMirrored = useAppStore((s) => s.eqMirrored);
  const setEqMirrored = useAppStore((s) => s.setEqMirrored);
  const eqPeakCaps = useAppStore((s) => s.eqPeakCaps);
  const setEqPeakCaps = useAppStore((s) => s.setEqPeakCaps);
  const animationPreset = useAppStore((s) => s.animationPreset);
  const setAnimationPreset = useAppStore((s) => s.setAnimationPreset);
  const pillSingleLyric = useAppStore((s) => s.pillSingleLyric);
  const setPillSingleLyric = useAppStore((s) => s.setPillSingleLyric);
  const animateWidgetLyrics = useAppStore((s) => s.animateWidgetLyrics);
  const setAnimateWidgetLyrics = useAppStore((s) => s.setAnimateWidgetLyrics);
  const idleIndicator = useAppStore((s) => s.idleIndicator);
  const setIdleIndicator = useAppStore((s) => s.setIdleIndicator);

  const visualizerActive = useAudioVisualizerStore((s) => s.active);
  const startVisualizer = useAudioVisualizerStore((s) => s.start);
  const stopVisualizer = useAudioVisualizerStore((s) => s.stop);

  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (target.closest("[data-theme-morph-trigger='true']")) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, [open, onClose]);

  const accentDisabled =
    customTheme.enabled ||
    (uiStyle === "material" && dynamicColors) ||
    (uiStyle !== "material" && adaptiveControls);

  return (
    <div
      ref={panelRef}
      data-open={open ? "true" : "false"}
      data-placement={placement}
      aria-hidden={!open}
      className={cn(
        "theme-morph-panel glass-panel absolute right-4 z-40 w-[390px] max-w-[calc(100vw-2rem)] max-h-[82vh] overflow-y-auto p-4 shadow-2xl",
        placement === "top-right"
          ? "top-[calc(100%+10px)] origin-top-right"
          : "bottom-[calc(100%+12px)] origin-bottom-right",
        !open && "pointer-events-none"
      )}
    >
      <div className="space-y-3.5 text-xs">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Palette className="h-4 w-4 text-primary" />
            <span>Theme &amp; Player Style</span>
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              className="h-7 w-7 rounded-full"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
            >
              {theme === "dark" ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="h-7 w-7 rounded-full"
              onClick={onClose}
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        {/* UI Style (9 Design Languages) */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Design Theme
          </p>
          <div className="grid grid-cols-3 gap-1">
            {UI_STYLE_OPTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                title={s.desc}
                onClick={() => setUiStyle(s.id)}
                className={cn(
                  "rounded-lg border px-2 py-1.5 text-[11px] font-semibold cursor-pointer transition-colors truncate",
                  uiStyle === s.id
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border/70 text-muted-foreground hover:bg-accent/50"
                )}
              >
                {s.shortLabel}
              </button>
            ))}
          </div>
        </div>

        {/* Dynamic Album Colors + Swatches + Quick Custom Accent */}
        <div className="space-y-2 rounded-xl border border-border/60 bg-background/30 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">
              {uiStyle === "material" ? "Dynamic Album Colors" : "Adaptive Player Controls"}
            </span>
            <Switch
              checked={uiStyle === "material" ? dynamicColors : adaptiveControls}
              onCheckedChange={(v) =>
                uiStyle === "material" ? setDynamicColors(v) : setAdaptiveControls(v)
              }
            />
          </div>
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="font-medium">Custom Theme Override</span>
            <div className="flex items-center gap-2">
              {customTheme.enabled && (
                <input
                  type="color"
                  aria-label="Custom accent color"
                  value={customTheme.accentHex}
                  onChange={(e) => setCustomTheme({ accentHex: e.target.value })}
                  className="h-5 w-6 cursor-pointer rounded border border-border bg-transparent p-0"
                />
              )}
              <Switch
                checked={customTheme.enabled}
                onCheckedChange={(v) => setCustomTheme({ enabled: v })}
              />
            </div>
          </div>
          <div className={cn("flex items-center justify-between gap-1.5 pt-1", accentDisabled && "opacity-40")}>
            {ACCENT_PRESETS.map((preset) => {
              const selected = accent === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={accentDisabled}
                  onClick={() => setAccent(preset.id)}
                  title={preset.label}
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-full transition-transform",
                    accentDisabled ? "cursor-not-allowed" : "cursor-pointer hover:scale-110",
                    selected && !accentDisabled && "ring-2 ring-foreground ring-offset-2 ring-offset-background"
                  )}
                  style={{ backgroundColor: preset.swatch }}
                >
                  {selected && !accentDisabled && <Check className="h-3.5 w-3.5 text-white" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Album Cover Shape */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Album Cover Shape
          </p>
          <div className="grid grid-cols-5 gap-1">
            {(["rounded", "square", "squircle", "circle", "vinyl"] as CoverShape[]).map((shape) => (
              <button
                key={shape}
                type="button"
                onClick={() => setCoverShape(shape)}
                className={cn(
                  "rounded-lg border py-1.5 text-[11px] font-medium capitalize cursor-pointer transition-colors",
                  coverShape === shape
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border/70 text-muted-foreground hover:bg-accent/50"
                )}
              >
                {shape}
              </button>
            ))}
          </div>
        </div>

        {/* Widget Style */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Widget Style
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: "classic-deck", label: "Classic Deck" },
                { id: "split-karaoke", label: "Split Karaoke" },
                { id: "pill-player", label: "Pill Player" },
                { id: "big-art", label: "Big Art" },
                { id: "vinyl-card", label: "Vinyl Card" },
              ] as const
            ).map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => setWidgetLayout(w.id)}
                className={cn(
                  "rounded-lg border px-2 py-1.5 text-[11px] font-medium cursor-pointer transition-colors",
                  widgetLayout === w.id
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border/70 text-muted-foreground hover:bg-accent/50"
                )}
              >
                {w.label}
              </button>
            ))}
          </div>
        </div>

        {/* Background Effect & Live Audio */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Background Visualizer
            </p>
            <button
              type="button"
              onClick={() => (visualizerActive ? stopVisualizer() : void startVisualizer())}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold cursor-pointer transition-colors",
                visualizerActive
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border/70 text-muted-foreground hover:bg-accent/50"
              )}
            >
              <AudioWaveform className="h-3 w-3" />
              {visualizerActive ? "Live Audio On" : "Enable Audio"}
            </button>
          </div>
          <div className="grid grid-cols-5 gap-1">
            {BACKGROUND_EFFECT_OPTIONS.map((fx) => (
              <button
                key={fx.id}
                type="button"
                title={fx.desc}
                onClick={() => setBackgroundEffect(fx.id)}
                className={cn(
                  "rounded-lg border py-1.5 px-1 text-[10px] font-medium cursor-pointer transition-colors truncate",
                  backgroundEffect === fx.id
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border/70 text-muted-foreground hover:bg-accent/50"
                )}
              >
                {fx.label}
              </button>
            ))}
          </div>

          {backgroundEffect === "custom" && (
            <div className="flex flex-wrap gap-1 pt-1">
              {customVisualizers.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setActiveCustomVisualizerId(v.id)}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-[10px] font-medium cursor-pointer",
                    activeCustomVisualizerId === v.id
                      ? "border-primary bg-primary/15 text-foreground"
                      : "border-border/70 text-muted-foreground"
                  )}
                >
                  {v.name}
                </button>
              ))}
            </div>
          )}

          {backgroundEffect !== "aurora" && backgroundEffect !== "custom" && (
            <div className="space-y-2 rounded-xl border border-border/60 bg-background/25 p-2.5 mt-1.5">
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    { id: "album", label: "Album" },
                    { id: "accent", label: "Accent" },
                    { id: "rainbow", label: "Rainbow" },
                    { id: "custom", label: "Custom" },
                  ] as { id: VisualizerColorMode; label: string }[]
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setVisualizerOptions({ colorMode: m.id })}
                    className={cn(
                      "rounded-md border py-1 text-[10px] font-medium cursor-pointer",
                      visualizerOptions.colorMode === m.id
                        ? "border-primary bg-primary/15 text-foreground"
                        : "border-border/70 text-muted-foreground"
                    )}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10px]">
                <label className="space-y-0.5">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Speed</span>
                    <span className="tabular-nums">{visualizerOptions.speed.toFixed(1)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.3}
                    max={2.4}
                    step={0.1}
                    value={visualizerOptions.speed}
                    onChange={(e) => setVisualizerOptions({ speed: Number(e.target.value) })}
                    className="w-full accent-primary"
                  />
                </label>
                <label className="space-y-0.5">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Intensity</span>
                    <span className="tabular-nums">{visualizerOptions.intensity.toFixed(1)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.3}
                    max={2.4}
                    step={0.1}
                    value={visualizerOptions.intensity}
                    onChange={(e) => setVisualizerOptions({ intensity: Number(e.target.value) })}
                    className="w-full accent-primary"
                  />
                </label>
                <label className="space-y-0.5">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Density</span>
                    <span className="tabular-nums">{visualizerOptions.density.toFixed(1)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={2.0}
                    step={0.1}
                    value={visualizerOptions.density}
                    onChange={(e) => setVisualizerOptions({ density: Number(e.target.value) })}
                    className="w-full accent-primary"
                  />
                </label>
                <label className="space-y-0.5">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Glow</span>
                    <span className="tabular-nums">{Math.round(visualizerOptions.glow * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.3}
                    max={1.5}
                    step={0.05}
                    value={visualizerOptions.glow}
                    onChange={(e) => setVisualizerOptions({ glow: Number(e.target.value) })}
                    className="w-full accent-primary"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Background Spectrum EQ Options */}
        <div className="space-y-1.5 rounded-xl border border-border/60 bg-background/25 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Spectrum EQ Options
            </p>
            {eqPreset === "custom" && (
              <span className="text-[10px] font-semibold text-primary">Custom Curve</span>
            )}
          </div>
          <div className="grid grid-cols-5 gap-1">
            {(
              [
                { id: "bars", label: "Bars" },
                { id: "segmented", label: "LED" },
                { id: "mirror", label: "Mirror" },
                { id: "dots", label: "Dots" },
                { id: "wave", label: "Curve" },
              ] as { id: EqStyle; label: string }[]
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setBackgroundEffect("spectrum");
                  setEqStyle(s.id);
                }}
                className={cn(
                  "rounded-lg border py-1 text-[11px] font-medium cursor-pointer transition-colors",
                  eqStyle === s.id
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border/70 text-muted-foreground hover:bg-accent/50"
                )}
              >
                {s.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-5 gap-1">
            {(Object.keys(EQ_PRESETS) as Exclude<EqPreset, "custom">[]).map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setBackgroundEffect("spectrum");
                  setEqPreset(id);
                }}
                className={cn(
                  "rounded-lg border py-1 text-[10px] font-medium cursor-pointer transition-colors truncate px-1",
                  eqPreset === id
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border/70 text-muted-foreground hover:bg-accent/50"
                )}
              >
                {EQ_PRESETS[id].label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => {
                setBackgroundEffect("spectrum");
                setEqMirrored(!eqMirrored);
              }}
              className={cn(
                "rounded-full border px-2 py-0.5 text-[10px] font-medium cursor-pointer",
                eqMirrored
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border/70 text-muted-foreground"
              )}
            >
              Mirrored: {eqMirrored ? "On" : "Off"}
            </button>
            <button
              type="button"
              onClick={() => {
                setBackgroundEffect("spectrum");
                setEqPeakCaps(!eqPeakCaps);
              }}
              className={cn(
                "rounded-full border px-2 py-0.5 text-[10px] font-medium cursor-pointer",
                eqPeakCaps
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border/70 text-muted-foreground"
              )}
            >
              Peak Caps: {eqPeakCaps ? "On" : "Off"}
            </button>
            <button
              type="button"
              onClick={() => {
                setBackgroundEffect("spectrum");
                const sizes = [16, 24, 32, 48, 64];
                const next = sizes[(sizes.indexOf(eqBarCount) + 1) % sizes.length];
                setEqBarCount(next);
              }}
              className="rounded-full border border-border/70 px-2 py-0.5 text-[10px] font-medium text-foreground cursor-pointer"
            >
              Bars: {eqBarCount}
            </button>
          </div>
        </div>

        {/* Animations & Lyric Pills */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Animations
            </span>
            <div className="inline-flex rounded-lg bg-muted p-0.5">
              {(["expressive", "smooth", "minimal"] as AnimationPreset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setAnimationPreset(p)}
                  className={cn(
                    "rounded-md px-2 py-0.5 text-[11px] font-medium capitalize cursor-pointer",
                    animationPreset === p ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"
                  )}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setPillSingleLyric(!pillSingleLyric)}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[11px] font-medium cursor-pointer",
                pillSingleLyric
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border/70 text-muted-foreground"
              )}
            >
              Pill Lyric: {pillSingleLyric ? "On" : "Off"}
            </button>
            <button
              type="button"
              onClick={() => setAnimateWidgetLyrics(!animateWidgetLyrics)}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[11px] font-medium cursor-pointer",
                animateWidgetLyrics
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border/70 text-muted-foreground"
              )}
            >
              Animate Lyrics: {animateWidgetLyrics ? "On" : "Off"}
            </button>
            <button
              type="button"
              onClick={() =>
                setIdleIndicator((idleIndicator === "ellipsis" ? "eq" : "ellipsis") as IdleIndicator)
              }
              className="rounded-full border border-border/70 px-2.5 py-1 text-[11px] font-medium text-foreground cursor-pointer"
            >
              Idle: {idleIndicator === "ellipsis" ? "•••" : "EQ"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
