import { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Laptop,
  Maximize2,
  Smartphone,
  Sparkles,
  Tablet,
  Tv,
} from "lucide-react";
import { DeskThingPlayer } from "@/components/deskthing/DeskThingPlayer";
import { ObsWidgetRenderer } from "@/components/obs/ObsWidgetRenderer";
import { cn } from "@/lib/utils";
import {
  type ObsLayout,
  type ObsTheme,
  useAppStore,
} from "@/store/appStore";

export type DemoSurface = "desktop" | "ambient" | "deskthing" | "mobile" | "obs";

interface DemoSwitcherProps {
  surface: DemoSurface;
  onSelectSurface: (surface: DemoSurface) => void;
}

const SURFACES: Array<{ id: DemoSurface; label: string; icon: typeof Laptop }> = [
  { id: "desktop", label: "Desktop", icon: Laptop },
  { id: "ambient", label: "Ambient", icon: Maximize2 },
  { id: "deskthing", label: "DeskThing", icon: Tablet },
  { id: "mobile", label: "Mobile", icon: Smartphone },
  { id: "obs", label: "OBS Overlay", icon: Tv },
];

export function DemoSwitcher({ surface, onSelectSurface }: DemoSwitcherProps) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="fixed bottom-3 left-1/2 z-[60] -translate-x-1/2">
      {collapsed ? (
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="flex items-center gap-1.5 rounded-full border border-primary/40 bg-zinc-950/90 px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xl backdrop-blur-xl cursor-pointer hover:border-primary"
        >
          <Sparkles className="h-3.5 w-3.5 text-primary" />
          <span>Glint Demo</span>
          <ChevronUp className="h-3.5 w-3.5 opacity-70" />
        </button>
      ) : (
        <div className="flex items-center gap-1 rounded-full border border-white/15 bg-zinc-950/90 p-1 text-white shadow-2xl backdrop-blur-xl">
          <div className="hidden sm:flex items-center gap-1.5 pl-2.5 pr-1.5 text-[11px] font-bold tracking-wide text-primary">
            <Sparkles className="h-3.5 w-3.5" />
            <span>DEMO</span>
          </div>
          {SURFACES.map((item) => {
            const active = surface === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSurface(item.id)}
                className={cn(
                  "flex items-center gap-1.5 rounded-full px-2.5 sm:px-3 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap",
                  active
                    ? "bg-primary text-primary-foreground shadow"
                    : "text-white/75 hover:bg-white/10 hover:text-white"
                )}
              >
                <item.icon className="h-3.5 w-3.5" />
                <span className="hidden xs:inline sm:inline">{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            title="Minimize demo bar"
            onClick={() => setCollapsed(true)}
            className="flex h-7 w-7 items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

export function DemoDeviceStage({ surface }: { surface: "deskthing" | "mobile" | "obs" }) {
  const obsLayout = useAppStore((s) => s.obsLayout);
  const obsTheme = useAppStore((s) => s.obsTheme);
  const obsFont = useAppStore((s) => s.obsFont);
  const obsAnimation = useAppStore((s) => s.obsAnimation);
  const obsShowLyrics = useAppStore((s) => s.obsShowLyrics);
  const obsShowEq = useAppStore((s) => s.obsShowEq);
  const obsShowProgress = useAppStore((s) => s.obsShowProgress);
  const obsShowAlbum = useAppStore((s) => s.obsShowAlbum);
  const obsShowTimestamps = useAppStore((s) => s.obsShowTimestamps);
  const obsShowCover = useAppStore((s) => s.obsShowCover);
  const obsFlip = useAppStore((s) => s.obsFlip);
  const obsGlow = useAppStore((s) => s.obsGlow);
  const obsScale = useAppStore((s) => s.obsScale);
  const obsOpacity = useAppStore((s) => s.obsOpacity);
  const obsRadius = useAppStore((s) => s.obsRadius);
  const obsAccentOverride = useAppStore((s) => s.obsAccentOverride);
  const obsAlign = useAppStore((s) => s.obsAlign);
  const setObsConfig = useAppStore((s) => s.setObsConfig);

  if (surface === "deskthing") {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-zinc-950 p-4 pb-16 overflow-auto">
        <div className="mb-3 text-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">
            DeskThing Hardware Simulator · 800×480
          </p>
          <p className="text-[11px] text-zinc-400">
            Click the top chevron or swipe down for Volume &amp; Theme controls · Scroll wheel skips tracks
          </p>
        </div>
        <div className="relative rounded-[30px] border-[10px] border-zinc-800 bg-black shadow-[0_30px_90px_rgba(0,0,0,0.85)] ring-1 ring-white/15">
          <div className="h-[480px] w-[800px] max-w-[calc(100vw-40px)] max-h-[calc(100vh-140px)] overflow-hidden rounded-[20px]">
            <DeskThingPlayer />
          </div>
        </div>
      </div>
    );
  }

  if (surface === "mobile") {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-zinc-950 p-4 pb-16 overflow-auto">
        <div className="mb-3 text-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">
            Mobile Companion Simulator · 390×780 Portrait
          </p>
          <p className="text-[11px] text-zinc-400">
            Portrait-first layouts for Android &amp; Mobile Web · Tap the top arrow to switch themes &amp; widgets
          </p>
        </div>
        <div className="relative rounded-[44px] border-[10px] border-zinc-800 bg-black shadow-[0_30px_90px_rgba(0,0,0,0.85)] ring-1 ring-white/15">
          <div className="h-[740px] w-[370px] max-w-[calc(100vw-36px)] max-h-[calc(100vh-140px)] overflow-hidden rounded-[34px]">
            <DeskThingPlayer forcePortrait />
          </div>
        </div>
      </div>
    );
  }

  const layouts: Array<{ id: ObsLayout; label: string }> = [
    { id: "glass-pill", label: "Glass Pill" },
    { id: "material-card", label: "Material Card" },
    { id: "vinyl", label: "Spinning Vinyl" },
    { id: "lyrics-bar", label: "Karaoke Lyrics" },
    { id: "ticker", label: "Stream Ticker" },
    { id: "poster", label: "Album Poster" },
  ];

  const themes: Array<{ id: ObsTheme; label: string }> = [
    { id: "glass", label: "Glass" },
    { id: "material", label: "Material" },
    { id: "liquid", label: "Liquid" },
    { id: "hardware", label: "Hardware" },
    { id: "brutalist", label: "Brutalist" },
    { id: "hifi", label: "Hi-Fi" },
  ];

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-[radial-gradient(circle_at_30%_25%,rgba(79,70,229,0.28),transparent_55%),radial-gradient(circle_at_75%_75%,rgba(16,185,129,0.22),transparent_55%),#09090d] p-6 pb-20">
      <div className="flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-white/10 bg-zinc-950/75 px-4 py-2.5 backdrop-blur-xl">
        <span className="text-[11px] font-bold uppercase tracking-wider text-primary mr-1">
          OBS Browser Source
        </span>
        {layouts.map((l) => (
          <button
            key={l.id}
            type="button"
            onClick={() => setObsConfig({ obsLayout: l.id })}
            className={cn(
              "rounded-full border px-2.5 py-1 text-[11px] font-medium cursor-pointer",
              obsLayout === l.id
                ? "border-primary bg-primary/20 text-white"
                : "border-white/10 text-zinc-400 hover:text-white"
            )}
          >
            {l.label}
          </button>
        ))}
        <span className="mx-1 h-4 w-px bg-white/15" />
        {themes.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setObsConfig({ obsTheme: t.id })}
            className={cn(
              "rounded-full border px-2.5 py-1 text-[11px] font-medium cursor-pointer",
              obsTheme === t.id
                ? "border-primary bg-primary/20 text-white"
                : "border-white/10 text-zinc-400 hover:text-white"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex flex-1 w-full max-w-4xl items-center justify-center">
        <ObsWidgetRenderer
          layout={obsLayout}
          theme={obsTheme}
          font={obsFont}
          animation={obsAnimation}
          autoHide={false}
          showLyrics={obsShowLyrics}
          showEq={obsShowEq}
          showProgress={obsShowProgress}
          showAlbum={obsShowAlbum}
          showTimestamps={obsShowTimestamps}
          showCover={obsShowCover}
          flip={obsFlip}
          glow={obsGlow}
          scale={obsScale}
          opacity={obsOpacity}
          radius={obsRadius}
          accentOverride={obsAccentOverride}
          align={obsAlign}
        />
      </div>

      <p className="text-xs text-zinc-400">
        Transparent Browser Source preview — customize all 8 layouts, fonts, and animations in Settings → OBS Widget.
      </p>
    </div>
  );
}
