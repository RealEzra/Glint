import { useContext } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Check, Disc3, Layers, RotateCcw } from "lucide-react";
import { ChoiceGrid, InPanel, Segmented, SettingRow, SliderRow, SwitchRow, type Choice } from "@/components/settings/controls";
import type { VisualizerFps } from "@/lib/audio/frameStats";
import { LyricsTiming } from "@/components/settings/LyricsTiming";
import { LayoutPreview, MiniLayoutPreview, ShapePreview, ThemePreview } from "@/components/settings/previews";
import { CustomVisualizerStudio } from "@/components/shared/CustomVisualizerStudio";
import { EqualizerBars } from "@/components/shared/EqualizerBars";
import { VisualizerColorInputs } from "@/components/shared/VisualizerColorInputs";
import { Button } from "@/components/ui/button";
import { MoreOptions } from "@/components/ui/more-options";
import { useWidgetStatus } from "@/hooks/useWidgetStatus";
import { setListening, useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import { SHAPE_LABELS } from "@/lib/coverShape";
import { MINI_LAYOUTS, MINI_OPACITY_OPTIONS, type MiniLayout, type MiniOpacity } from "@/lib/miniWidget";
import { hasDesktopPages, isAndroidRuntime, isDemoMode, isTauriRuntime } from "@/lib/runtime";
import { cn } from "@/lib/utils";
import type { BuiltInEffect } from "@/lib/visualizer/engine";
import { fromBuiltIn, newId } from "@/lib/visualizer/templates";
import {
  ACCENT_PRESETS,
  BACKGROUND_EFFECT_OPTIONS,
  EQ_BAND_LABELS,
  EQ_PRESETS,
  UI_STYLE_OPTIONS,
  type AnimationPreset,
  type CoverShape,
  type EqPreset,
  type EqStyle,
  type GlassIntensity,
  type IdleIndicator,
  type LyricsSize,
  type RomanizedLyrics,
  type UiStyle,
  type VisualizerColorMode,
  type WidgetLayout,
  useAppStore,
} from "@/store/appStore";

/** Phones, the Car Thing and the like have no room for Stage. */
export const DEVICE_LAYOUT_OPTIONS: Choice<Exclude<WidgetLayout, "stage">>[] = [
  { id: "split-karaoke", label: "Split Karaoke", desc: "The song on one side, lyrics on the other" },
  { id: "classic-deck", label: "Classic Deck", desc: "Cover and controls in one wide card" },
  { id: "pill-player", label: "Pill Player", desc: "A slim bar with the lyric line below" },
  { id: "big-art", label: "Big Art", desc: "The cover takes the spotlight" },
  { id: "vinyl-card", label: "Vinyl Card", desc: "A record you can drag to seek" },
];
export const LAYOUT_OPTIONS: Choice<WidgetLayout>[] = [
  { id: "stage", label: "Stage", desc: "Fills the window with the cover and large lyrics" },
  ...DEVICE_LAYOUT_OPTIONS,
];

const SHAPE_OPTIONS = (Object.keys(SHAPE_LABELS) as CoverShape[]).map((id) => ({ id, label: SHAPE_LABELS[id] }));

/* ---- Layout ---- */

export function LayoutOptions() {
  const inPanel = useContext(InPanel);
  const layout = useAppStore((s) => s.widgetLayout);
  const setLayout = useAppStore((s) => s.setWidgetLayout);
  const autoHide = useAppStore((s) => s.ambientAutoHide);
  const setAutoHide = useAppStore((s) => s.setAmbientAutoHide);
  const seekShape = useAppStore((s) => s.seekShape);
  const setSeekShape = useAppStore((s) => s.setSeekShape);
  return (
    <>
      <SettingRow stacked id="setting-ambient-layout" label="Ambient layout" desc={!inPanel && "How the full-screen player is arranged. Other screens keep their own layout."}>
        <ChoiceGrid label="Ambient layout" options={LAYOUT_OPTIONS} value={layout} onChange={setLayout} picture={(id) => <LayoutPreview layout={id} />} className={inPanel ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-3"} />
      </SettingRow>
      {/* Vinyl Card always shows a record, so inside the player there's nothing to choose */}
      {!(inPanel && layout === "vinyl-card") && <CoverShapeOption />}
      <SwitchRow
        id="setting-hide-controls-when-idle"
        label="Hide controls when idle"
        desc="Fades the buttons in the Ambient player and the mini widget out while music plays. Move, tap or press a key to bring them back."
        checked={autoHide}
        onChange={setAutoHide}
      />
      {(hasDesktopPages() || isDemoMode()) && (
        <SwitchRow
          id="setting-seek-shape"
          label="Show the song's shape"
          desc="Draws the loud and quiet parts on the seek bar, for songs from your library."
          checked={seekShape}
          onChange={setSeekShape}
        />
      )}
    </>
  );
}

export function CoverShapeOption() {
  const inPanel = useContext(InPanel);
  const shape = useAppStore((s) => s.coverShape);
  const setShape = useAppStore((s) => s.setCoverShape);
  return (
    <SettingRow stacked id="setting-album-cover-shape" label="Album cover shape" desc={!inPanel && "Used everywhere covers show the song that's playing. The Vinyl Card layout always shows a record."}>
      <ChoiceGrid label="Album cover shape" options={SHAPE_OPTIONS} value={shape} onChange={setShape} picture={(id) => <ShapePreview shape={id} />} className="grid-cols-5" />
    </SettingRow>
  );
}

/* ---- Mini widget ---- */

export function MiniWidgetOptions() {
  const layout = useAppStore((s) => s.miniLayout);
  const style = useAppStore((s) => s.miniStyle);
  const shape = useAppStore((s) => s.miniShape);
  const opacity = useAppStore((s) => s.miniOpacity);
  const onTop = useAppStore((s) => s.miniOnTop);
  const locked = useAppStore((s) => s.miniLocked);
  const atStart = useAppStore((s) => s.miniAtStart);
  const setMini = useAppStore((s) => s.setMini);
  const setMiniMode = useAppStore((s) => s.setMiniMode);
  const { open, clickThrough } = useWidgetStatus();
  const same = { id: "same" as const, label: "Same as Glint" };
  return (
    <>
      <SettingRow id="setting-mini-widget" label="Mini widget" desc="A small player that stays over your other windows. Right-click it for these options and more.">
        <Button variant="outline" size="sm" className="shrink-0" onClick={() => setMiniMode(!open)}>{open ? "Close widget" : "Open widget"}</Button>
      </SettingRow>
      <SwitchRow
        id="setting-mini-click-through"
        label="Click through the widget"
        desc={open ? "Clicks go to what's behind it, until you turn this off." : "Clicks go to what's behind it. Open the widget first."}
        checked={clickThrough}
        disabled={!open}
        onChange={(enabled) => void invoke("set_widget_click_through", { enabled }).catch(() => {})}
      />
      <SettingRow stacked id="setting-mini-layout" label="Widget layout">
        <ChoiceGrid<MiniLayout> label="Widget layout" options={MINI_LAYOUTS} value={layout} onChange={(miniLayout) => setMini({ miniLayout })} picture={(id) => <MiniLayoutPreview layout={id} />} className="grid-cols-3" />
      </SettingRow>
      <SettingRow stacked id="setting-mini-background" label="Widget background" desc="How much of your desktop shows through. It's blurred when your system supports it, and always solid on Linux.">
        <Segmented<MiniOpacity> label="Widget background" options={MINI_OPACITY_OPTIONS} value={opacity} onChange={(miniOpacity) => setMini({ miniOpacity })} />
      </SettingRow>
      <SwitchRow id="setting-mini-at-start" label="Open the widget when Glint starts" checked={atStart} onChange={(miniAtStart) => setMini({ miniAtStart })} />
      <SwitchRow id="setting-mini-on-top" label="Keep the widget on top" checked={onTop} onChange={(miniOnTop) => setMini({ miniOnTop })} />
      <SwitchRow id="setting-mini-locked" label="Lock the widget" desc="Keeps it from being moved or resized by accident." checked={locked} onChange={(miniLocked) => setMini({ miniLocked })} />
      <MoreOptions label="Widget style and cover">
        <SettingRow stacked id="setting-mini-style" label="Widget style">
          <ChoiceGrid<UiStyle | "same"> label="Widget style" options={[same, ...UI_STYLE_OPTIONS]} value={style} onChange={(miniStyle) => setMini({ miniStyle })} className="grid-cols-2 sm:grid-cols-4" />
        </SettingRow>
        <SettingRow stacked id="setting-mini-shape" label="Widget cover shape">
          <ChoiceGrid<CoverShape | "same"> label="Widget cover shape" options={[same, ...SHAPE_OPTIONS]} value={shape} onChange={(miniShape) => setMini({ miniShape })} className="grid-cols-3 sm:grid-cols-6" />
        </SettingRow>
      </MoreOptions>
    </>
  );
}

/* ---- Colors ---- */

export function ThemeOptions() {
  const inPanel = useContext(InPanel);
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const uiStyle = useAppStore((s) => s.uiStyle);
  const setUiStyle = useAppStore((s) => s.setUiStyle);
  const glassIntensity = useAppStore((s) => s.glassIntensity);
  const setGlassIntensity = useAppStore((s) => s.setGlassIntensity);
  const options: Choice<UiStyle>[] = UI_STYLE_OPTIONS.map((s) => ({ id: s.id, label: inPanel ? s.shortLabel : s.label, desc: s.desc }));
  return (
    <>
      <SwitchRow id="setting-dark-mode" label="Dark mode" desc={uiStyle === "hifi" && "Retro Hi-Fi is always dark."} disabled={uiStyle === "hifi"} checked={theme === "dark" || uiStyle === "hifi"} onChange={(on) => setTheme(on ? "dark" : "light")} />
      <SettingRow stacked id="setting-design-theme" label="Design theme" desc={!inPanel && "Changes how all of Glint looks on this device."}>
        <ChoiceGrid label="Design theme" options={options} value={uiStyle} onChange={setUiStyle} picture={(id) => <ThemePreview style={id} />} className={inPanel ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-5"} />
      </SettingRow>
      {uiStyle === "glass" && (
        <SettingRow id="setting-glass-strength" label="Glass strength" desc="How blurred the panels are.">
          <Segmented<GlassIntensity> label="Glass strength" options={[{ id: "subtle", label: "Subtle" }, { id: "rich", label: "Frosted" }]} value={glassIntensity} onChange={setGlassIntensity} />
        </SettingRow>
      )}
    </>
  );
}

export function AccentOptions() {
  const uiStyle = useAppStore((s) => s.uiStyle);
  const accent = useAppStore((s) => s.accent);
  const pickAccent = useAppStore((s) => s.pickAccent);
  const dynamicColors = useAppStore((s) => s.dynamicColors);
  const setDynamicColors = useAppStore((s) => s.setDynamicColors);
  const adaptiveControls = useAppStore((s) => s.adaptiveControls);
  const setAdaptiveControls = useAppStore((s) => s.setAdaptiveControls);
  const customTheme = useAppStore((s) => s.customTheme);
  const material = uiStyle === "material";
  const fromAlbum = !customTheme.enabled && (material ? dynamicColors : adaptiveControls);
  const swatch = "flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition-transform hover:scale-110";
  const ring = "ring-2 ring-foreground ring-offset-2 ring-offset-background";
  return (
    <>
      <SettingRow
        stacked
        id="setting-accent-color"
        label="Accent color"
        desc={customTheme.enabled ? "Your custom theme uses this color." : fromAlbum ? "Follows the album cover. Pick a color to keep it the same." : "Stays the same for every song."}
      >
        <div role="group" aria-label="Accent color" className="flex flex-wrap items-center gap-3">
          {!customTheme.enabled && (
            <button
              type="button"
              aria-pressed={fromAlbum}
              onClick={() => (material ? setDynamicColors(true) : setAdaptiveControls(true))}
              className={cn(
                "flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium",
                fromAlbum ? "border-primary bg-primary/12 text-foreground" : "border-border/70 text-muted-foreground hover:bg-accent/60"
              )}
            >
              <Disc3 aria-hidden className="h-3.5 w-3.5" /> From the album
            </button>
          )}
          {ACCENT_PRESETS.map((preset) => {
            const selected = customTheme.enabled ? customTheme.accentHex.toLowerCase() === preset.swatch : !fromAlbum && accent === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-label={preset.label}
                title={preset.label}
                aria-pressed={selected}
                onClick={() => pickAccent(preset.id)}
                className={cn(swatch, selected && ring)}
                style={{ backgroundColor: preset.swatch }}
              >
                {selected && <Check className="h-4 w-4 text-white" />}
              </button>
            );
          })}
        </div>
      </SettingRow>
      {!material && (
        <SwitchRow
          id="setting-album-background"
          label="Tint the background from the album"
          desc="On Home and in the Ambient player."
          checked={dynamicColors}
          onChange={setDynamicColors}
        />
      )}
    </>
  );
}

export function CustomThemeOptions() {
  const customTheme = useAppStore((s) => s.customTheme);
  const setCustomTheme = useAppStore((s) => s.setCustomTheme);
  const color = "h-8 w-10 cursor-pointer rounded border border-border bg-transparent p-0.5";
  return (
    <>
      <SwitchRow
        id="setting-custom-theme"
        label="Custom theme"
        desc="Change the colors, corners and borders of the theme you picked."
        checked={customTheme.enabled}
        onChange={(enabled) => setCustomTheme({ enabled })}
      />
      {customTheme.enabled && (
        <div className="space-y-4 rounded-xl border border-border/60 bg-background/40 p-3">
          <SettingRow label="Accent color">
            <input type="color" aria-label="Custom accent color" value={customTheme.accentHex} onChange={(e) => setCustomTheme({ accentHex: e.target.value })} className={color} />
          </SettingRow>
          <SettingRow label="Panel color" desc={customTheme.surfaceHex ? undefined : "Uses the theme's own color."}>
            <div className="flex items-center gap-1.5">
              {customTheme.surfaceHex && <Button variant="ghost" size="sm" onClick={() => setCustomTheme({ surfaceHex: "" })}>Clear</Button>}
              <input type="color" aria-label="Custom panel color" value={customTheme.surfaceHex || "#18181f"} onChange={(e) => setCustomTheme({ surfaceHex: e.target.value })} className={color} />
            </div>
          </SettingRow>
          <SliderRow label="Corner radius" value={customTheme.radiusPx} shown={`${customTheme.radiusPx}px`} min={0} max={32} step={2} onChange={(radiusPx) => setCustomTheme({ radiusPx })} />
          <SliderRow label="Panel opacity" value={Math.round(customTheme.panelOpacity * 100)} shown={`${Math.round(customTheme.panelOpacity * 100)}%`} min={35} max={100} step={5} onChange={(v) => setCustomTheme({ panelOpacity: v / 100 })} />
          <SliderRow label="Border width" value={customTheme.borderWidthPx} shown={`${customTheme.borderWidthPx}px`} min={0} max={3} step={0.5} onChange={(borderWidthPx) => setCustomTheme({ borderWidthPx })} />
        </div>
      )}
    </>
  );
}

/* ---- Lyrics ---- */

export function LyricsOptions() {
  const inPanel = useContext(InPanel);
  const layout = useAppStore((s) => s.widgetLayout);
  const ambientLyrics = useAppStore((s) => s.ambientLyrics);
  const setAmbientLyrics = useAppStore((s) => s.setAmbientLyrics);
  const size = useAppStore((s) => s.lyricsSize);
  const setSize = useAppStore((s) => s.setLyricsSize);
  const interludes = useAppStore((s) => s.showKaraokeInterludes);
  const setInterludes = useAppStore((s) => s.setShowKaraokeInterludes);
  const romanized = useAppStore((s) => s.romanizedLyrics);
  const setRomanized = useAppStore((s) => s.setRomanizedLyrics);
  const furigana = useAppStore((s) => s.furigana);
  const setFurigana = useAppStore((s) => s.setFurigana);

  // Stage and Split Karaoke have room for all the lyrics, and every other layout has the single line.
  // Inside the player only the options for the current layout make a difference.
  const split = layout === "split-karaoke" || layout === "stage";
  const showPanelOptions = !inPanel || split;
  // On the Settings page they have their own card
  const showLineOptions = inPanel && !split;
  return (
    <>
      <SettingRow id="setting-lyrics-timing" label="Lyrics timing" desc="For all songs. To fix the timing or words of one song, open Karaoke while it plays.">
        <LyricsTiming />
      </SettingRow>
      <SettingRow
        stacked
        id="setting-romanized-lyrics"
        label="Lyrics in Latin letters"
        desc={inPanel ? undefined : "Spells out Japanese, Korean, Chinese, Cyrillic, and Greek lyrics so you can sing along. It works offline and can get some words wrong. The single lyric line has no room for both, so it only changes with Instead."}
      >
        <Segmented<RomanizedLyrics>
          label="Lyrics in Latin letters"
          options={[{ id: "off", label: "Off" }, { id: "below", label: "Below the lyrics" }, { id: "instead", label: "Instead" }]}
          value={romanized}
          onChange={setRomanized}
        />
      </SettingRow>
      {!inPanel && (
        <SwitchRow
          id="setting-furigana"
          label="Furigana"
          desc="Small kana above the kanji in Japanese lyrics, on the Karaoke page. It works offline. Names are often read wrong."
          checked={furigana}
          onChange={setFurigana}
        />
      )}
      {showPanelOptions && (
        <SettingRow id="setting-lyrics-size" label="Lyrics size" desc={inPanel ? undefined : "On the Karaoke page and in lyrics panels."}>
          <Segmented<LyricsSize> label="Lyrics size" options={[{ id: "sm", label: "Small" }, { id: "md", label: "Medium" }, { id: "lg", label: "Large" }]} value={size} onChange={setSize} />
        </SettingRow>
      )}
      {showPanelOptions && (
        <>
          <SwitchRow id="setting-lyrics-panel" label="Lyrics panel" desc={inPanel ? undefined : "Next to the song in the Stage and Split Karaoke layouts."} checked={ambientLyrics} onChange={setAmbientLyrics} />
          <SwitchRow id="setting-instrumental-dots" label="Dots during instrumental parts" desc="Shows three dots in intros and breaks." checked={interludes} onChange={setInterludes} />
        </>
      )}
      {showLineOptions && <LyricLineOptions />}
    </>
  );
}

export function LyricLineOptions() {
  const inPanel = useContext(InPanel);
  const lyricLine = useAppStore((s) => s.pillSingleLyric);
  const setLyricLine = useAppStore((s) => s.setPillSingleLyric);
  const animate = useAppStore((s) => s.animateWidgetLyrics);
  const setAnimate = useAppStore((s) => s.setAnimateWidgetLyrics);
  const gap = useAppStore((s) => s.idleIndicator);
  const setGap = useAppStore((s) => s.setIdleIndicator);
  return (
    <>
      <SwitchRow id="setting-lyric-line" label="Show the lyric line" checked={lyricLine} onChange={setLyricLine} />
      {lyricLine && (
        <>
          <SwitchRow
            id="setting-animate-lyric-line"
            label="Light up each word"
            desc={inPanel ? undefined : `As it's sung.${isAndroidRuntime() ? "" : " Also applies to the stream overlay preview."}`}
            checked={animate}
            onChange={setAnimate}
          />
          <SettingRow id="setting-lyric-gap-indicator" label="When nobody sings" desc={inPanel ? undefined : "What the line shows in intros and breaks."}>
            <Segmented<IdleIndicator> label="When nobody sings" options={[{ id: "ellipsis", label: "Dots" }, { id: "eq", label: "Equalizer" }]} value={gap} onChange={setGap} />
          </SettingRow>
        </>
      )}
    </>
  );
}

export function AnimationFeelOption() {
  const preset = useAppStore((s) => s.animationPreset);
  const setPreset = useAppStore((s) => s.setAnimationPreset);
  return (
    <SettingRow id="setting-animation-feel" label="Animation feel">
      <Segmented<AnimationPreset> label="Animation feel" options={[{ id: "expressive", label: "Bouncy" }, { id: "smooth", label: "Smooth" }, { id: "minimal", label: "Minimal" }]} value={preset} onChange={setPreset} />
    </SettingRow>
  );
}

/* ---- Visualizer ---- */

const EFFECTS = BACKGROUND_EFFECT_OPTIONS.map(({ id, label, desc }) => ({ id, label, desc }));
const FRAME_RATES: Choice<VisualizerFps>[] = [
  { id: "30", label: "30" },
  { id: "60", label: "60" },
  { id: "max", label: "Max" },
];
const COLOR_MODES: Choice<VisualizerColorMode>[] = [
  { id: "album", label: "Album" },
  { id: "accent", label: "Accent" },
  { id: "rainbow", label: "Rainbow" },
  { id: "custom", label: "Custom" },
];
const EQ_STYLES: Choice<EqStyle>[] = [
  { id: "bars", label: "Bars" },
  { id: "segmented", label: "LED" },
  { id: "mirror", label: "Mirror" },
  { id: "dots", label: "Dots" },
  { id: "wave", label: "Curve" },
];
const EQ_PRESET_OPTIONS = (Object.keys(EQ_PRESETS) as Exclude<EqPreset, "custom">[]).map((id) => ({ id: id as EqPreset, label: EQ_PRESETS[id].label }));

export function VisualizerOptions() {
  const inPanel = useContext(InPanel);
  const active = useAudioVisualizerStore((s) => s.active);
  const error = useAudioVisualizerStore((s) => s.error);
  const sensitivity = useAudioVisualizerStore((s) => s.sensitivity);
  const setSensitivity = useAudioVisualizerStore((s) => s.setSensitivity);
  const effect = useAppStore((s) => s.backgroundEffect);
  const setEffect = useAppStore((s) => s.setBackgroundEffect);
  const fps = useAppStore((s) => s.visualizerFps);
  const setFps = useAppStore((s) => s.setVisualizerFps);
  const beatSync = useAppStore((s) => s.beatSync);
  const setBeatSync = useAppStore((s) => s.setBeatSync);
  const pulseStrength = useAppStore((s) => s.pulseStrength);
  const setPulseStrength = useAppStore((s) => s.setPulseStrength);
  const followMood = useAppStore((s) => s.followMood);
  const setFollowMood = useAppStore((s) => s.setFollowMood);
  return (
    <>
      <SettingRow stacked id="setting-background-visualizer" label="Background" desc={!inPanel && "What moves behind the Ambient player. Aurora is a calm glow and the others react to the music."}>
        <ChoiceGrid label="Background" options={EFFECTS} value={effect} onChange={setEffect} className={inPanel ? "grid-cols-3 sm:grid-cols-4" : "grid-cols-3 sm:grid-cols-5"} />
      </SettingRow>

      <SettingRow
        id="setting-visualizer-audio"
        label="React to the music"
        desc={
          isAndroidRuntime()
            ? "Reads the audio your apps are playing. Android calls this microphone access, but Glint never uses the microphone."
            : isTauriRuntime()
            ? "Listens to the sound this computer is playing. Nothing is recorded or saved."
            : 'Pick a screen or tab and check "Share system audio".'
        }
      >
        <Button variant={active ? "outline" : "default"} size="sm" className="shrink-0 rounded-full px-4" onClick={() => void setListening(!active)}>
          {active ? "Stop" : "Turn on"}
        </Button>
      </SettingRow>
      {error && <p role="alert" className="text-xs text-amber-500">{error}</p>}
      {active && (
        <>
          {!inPanel && (
            <div className="flex items-center justify-center rounded-xl border border-border/60 bg-muted/30 py-3">
              <EqualizerBars bars={16} className="h-8 gap-1" />
            </div>
          )}
          <SliderRow label="Sensitivity" value={Math.round(sensitivity * 100)} shown={`${Math.round(sensitivity * 100)}%`} min={50} max={220} step={5} onChange={(v) => setSensitivity(v / 100)} />
          <SliderRow label="Movement" value={Math.round(pulseStrength * 100)} shown={pulseStrength ? `${Math.round(pulseStrength * 100)}%` : "Off"} min={0} max={150} step={10} onChange={(v) => setPulseStrength(v / 100)} />
          <SwitchRow id="setting-follow-mood" label="Follow the song's mood" desc="The background is calmer in quiet parts and brighter in big ones." checked={followMood} onChange={setFollowMood} />
        </>
      )}

      {(!inPanel || effect !== "aurora") && (
        <>
          <SwitchRow id="setting-beat-sync" label="Follow the beat" desc="Visualizers pulse on each beat while React to the music is on." checked={beatSync} onChange={setBeatSync} />
          <SettingRow id="setting-visualizer-fps" label="Frame rate" desc={isAndroidRuntime() ? "60 is smoother, but warms your phone more." : "Higher is smoother but uses more power. Max follows your screen."}>
            {/* A phone's screen never goes above 60 here, so Max is the same as 60 */}
            <Segmented label="Frame rate" options={isAndroidRuntime() ? FRAME_RATES.filter((r) => r.id !== "max") : FRAME_RATES} value={isAndroidRuntime() && fps === "max" ? "60" : fps} onChange={setFps} />
          </SettingRow>
        </>
      )}

      {effect !== "aurora" && (
        <MoreOptions id="setting-visualizer-studio" label={effect === "custom" ? "Visualizer studio" : "Fine-tune"}>
          {effect === "custom" ? <CustomVisualizerStudio /> : <MakeYourOwn effect={effect} />}
          <VisualizerTuning />
          {effect === "spectrum" && <SpectrumOptions />}
        </MoreOptions>
      )}
    </>
  );
}

/** Turns a built-in effect into layers that can be changed. */
function MakeYourOwn({ effect }: { effect: BuiltInEffect }) {
  const copy = () => {
    const { visualizerOptions, eqStyle, eqBarCount, eqMirrored, eqPeakCaps, upsertCustomVisualizer } = useAppStore.getState();
    const name = EFFECTS.find((e) => e.id === effect)?.label ?? "visualizer";
    upsertCustomVisualizer({ id: newId("custom"), ...fromBuiltIn(effect, name, visualizerOptions, { style: eqStyle, count: eqBarCount, mirrored: eqMirrored, peaks: eqPeakCaps }) });
  };
  return (
    <SettingRow label="Make your own version" desc="Opens a copy in the studio, where you can add layers and choose how it reacts.">
      <Button variant="outline" size="sm" className="shrink-0" onClick={copy}><Layers /> Customize</Button>
    </SettingRow>
  );
}

function VisualizerTuning() {
  const layered = useAppStore((s) => s.backgroundEffect === "custom");
  const ownColors = useAppStore((s) => s.backgroundEffect === "custom" && !(s.customVisualizers.find((v) => v.id === s.activeCustomVisualizerId) ?? s.customVisualizers[0])?.useAlbumColors);
  const options = useAppStore((s) => s.visualizerOptions);
  const set = useAppStore((s) => s.setVisualizerOptions);
  const reset = useAppStore((s) => s.resetVisualizerOptions);
  const times = (v: number) => `${v.toFixed(1)}×`;
  return (
    <div className={cn("space-y-4", layered && "border-t border-border/60 pt-4")}>
      {layered && <p className="text-sm font-medium">All visualizers</p>}
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        <SliderRow label="Speed" value={options.speed} shown={times(options.speed)} min={0.3} max={2.4} step={0.1} onChange={(speed) => set({ speed })} />
        {/* Layers have their own */}
        {!layered && <SliderRow label="Intensity" value={options.intensity} shown={times(options.intensity)} min={0.3} max={2.4} step={0.1} onChange={(intensity) => set({ intensity })} />}
        {!layered && <SliderRow label="Density" value={options.density} shown={times(options.density)} min={0.4} max={2} step={0.1} onChange={(density) => set({ density })} />}
        {!layered && <SliderRow label="Glow" value={options.glow} shown={`${Math.round(options.glow * 100)}%`} min={0.3} max={1.5} step={0.05} onChange={(glow) => set({ glow })} />}
        <SliderRow label="Line width" value={options.lineWidth} shown={`${options.lineWidth.toFixed(1)}px`} min={1} max={6} step={0.5} onChange={(lineWidth) => set({ lineWidth })} />
      </div>
      {!ownColors && (
        <SettingRow stacked label="Visualizer colors">
          <ChoiceGrid label="Visualizer colors" options={COLOR_MODES} value={options.colorMode} onChange={(colorMode) => set({ colorMode })} className="grid-cols-4" />
          <VisualizerColorInputs />
        </SettingRow>
      )}
      <Button variant="ghost" size="sm" onClick={reset}><RotateCcw /> Reset these</Button>
    </div>
  );
}

function SpectrumOptions() {
  const style = useAppStore((s) => s.eqStyle);
  const setStyle = useAppStore((s) => s.setEqStyle);
  const preset = useAppStore((s) => s.eqPreset);
  const setPreset = useAppStore((s) => s.setEqPreset);
  const bands = useAppStore((s) => s.eqBands);
  const setBand = useAppStore((s) => s.setEqBand);
  const bars = useAppStore((s) => s.eqBarCount);
  const setBars = useAppStore((s) => s.setEqBarCount);
  const mirrored = useAppStore((s) => s.eqMirrored);
  const setMirrored = useAppStore((s) => s.setEqMirrored);
  const peaks = useAppStore((s) => s.eqPeakCaps);
  const setPeaks = useAppStore((s) => s.setEqPeakCaps);
  return (
    <div className="space-y-4 border-t border-border/60 pt-4">
      <SettingRow stacked label="Spectrum style">
        <ChoiceGrid label="Spectrum style" options={EQ_STYLES} value={style} onChange={setStyle} className="grid-cols-5" />
      </SettingRow>
      <SliderRow label="Bars" value={bars} shown={String(bars)} min={16} max={64} step={4} onChange={setBars} />
      <SwitchRow label="Mirror left and right" checked={mirrored} onChange={setMirrored} />
      <SwitchRow label="Hold peaks" checked={peaks} onChange={setPeaks} />
      <SettingRow stacked label="Which sounds stand out" desc="Changes the picture, not what you hear.">
        <ChoiceGrid label="Which sounds stand out" options={EQ_PRESET_OPTIONS} value={preset} onChange={setPreset} className="grid-cols-3 sm:grid-cols-5" />
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 pt-1">
          {EQ_BAND_LABELS.map((label, i) => (
            <SliderRow key={label} label={label} value={Math.round(bands[i] * 100)} shown={`${Math.round(bands[i] * 100)}%`} min={20} max={220} step={5} onChange={(v) => setBand(i, v / 100)} />
          ))}
        </div>
      </SettingRow>
    </div>
  );
}
