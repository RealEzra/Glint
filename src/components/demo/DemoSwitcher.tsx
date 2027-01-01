import { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Laptop,
  Maximize2,
  PictureInPicture2,
  Radio,
  Smartphone,
  Sparkles,
  Tablet,
  Tv,
  Volume2,
  VolumeX,
} from "lucide-react";
import { DemoMenus } from "@/components/demo/DemoMenus";
import { DeskThingPlayer } from "@/components/deskthing/DeskThingPlayer";
import { ObsWidgetRenderer } from "@/components/obs/ObsWidgetRenderer";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { LAYOUT_LABELS, THEME_LABELS } from "@/lib/obs";
import { useDemoSound } from "@/lib/demo/demoSound";
import { cn } from "@/lib/utils";
import {
  type ObsLayout,
  type ObsTheme,
  useAppStore,
} from "@/store/appStore";

export type DemoSurface = "desktop" | "ambient" | "tv" | "deskthing" | "mobile" | "obs";

interface DemoSwitcherProps {
  /** Null for the mini widget, which is opened from the website or from inside Glint. */
  surface: DemoSurface | null;
  onSelectSurface: (surface: DemoSurface) => void;
}

const SURFACES: Array<{ id: DemoSurface; label: string; icon: typeof Laptop }> = [
  { id: "desktop", label: "Desktop", icon: Laptop },
  { id: "ambient", label: "Ambient", icon: Maximize2 },
  { id: "tv", label: "TV", icon: Tv },
  { id: "deskthing", label: "DeskThing", icon: Tablet },
  { id: "mobile", label: "Mobile", icon: Smartphone },
  { id: "obs", label: "Stream overlay", icon: Radio },
];

/** On phones the bar has no room for all of them side by side. */
function SurfaceMenu({ surface, onSelectSurface }: DemoSwitcherProps) {
  const { label, icon: Icon } = SURFACES.find((s) => s.id === surface) ?? { label: "Mini widget", icon: PictureInPicture2 };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={`Show Glint as: ${label}`} className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground sm:hidden">
        <Icon className="h-3.5 w-3.5" />
        {label}
        <ChevronUp aria-hidden className="h-3 w-3 opacity-70" />
      </DropdownMenuTrigger>
      <DropdownMenuContent data-demo-menu side="top" sideOffset={10} className="z-[80]">
        {SURFACES.map((item) => (
          <DropdownMenuItem key={item.id} onSelect={() => onSelectSurface(item.id)}>
            <item.icon className="text-muted-foreground" /> {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The music starts silent, because browsers don't let a page make sound before someone clicks. */
function SoundButton() {
  const sound = useDemoSound((s) => s.sound);
  const on = sound === "on";
  const label = on ? "Turn off sound" : "Turn on sound";
  return (
    <button
      type="button"
      aria-label={label}
      title={on ? label : "Hear the music. Glint makes it up right here, for this demo."}
      onClick={() => useDemoSound.setState({ sound: on ? "off" : "on" })}
      className={cn(
        "flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 sm:px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
        sound === "waiting" ? "bg-white text-zinc-950 hover:bg-white/85" : "text-white/75 hover:bg-white/10 hover:text-white"
      )}
    >
      {on ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
      {sound === "waiting" && <span className="hidden sm:inline">{label}</span>}
    </button>
  );
}

export function DemoSwitcher({ surface, onSelectSurface }: DemoSwitcherProps) {
  const [chosen, setCollapsed] = useState<boolean | null>(null);
  // The TV view fills the screen, so the bar would cover it
  const collapsed = chosen ?? surface === "tv";

  return (
    <div
      data-demo-switcher
      className={cn(
        "fixed left-1/2 z-[60] -translate-x-1/2",
        // Sit above the player bar, and the navigation on phones, rather than covering them
        surface === "desktop" ? "bottom-32 md:bottom-[100px]" : surface === "tv" ? "bottom-1" : "bottom-3"
      )}
    >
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
          <div className="hidden sm:flex items-center gap-1.5 pl-2.5 pr-1.5 text-xs font-bold tracking-wide text-primary">
            <Sparkles className="h-3.5 w-3.5" />
            <span>DEMO</span>
          </div>
          <SurfaceMenu surface={surface} onSelectSurface={onSelectSurface} />
          {SURFACES.map((item) => {
            const active = surface === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectSurface(item.id)}
                className={cn(
                  "hidden sm:flex items-center gap-1.5 rounded-full px-2 sm:px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap",
                  active
                    ? "bg-primary text-primary-foreground shadow"
                    : "text-white/75 hover:bg-white/10 hover:text-white"
                )}
              >
                <item.icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
          <DemoMenus show={onSelectSurface} />
          <SoundButton />
          <button
            type="button"
            title="Minimize demo bar"
            aria-label="Minimize demo bar"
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
  const [obsBg, setObsBg] = useState<"stream" | "sunset" | "bright" | "checker">("stream");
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
  const obsBeat = useAppStore((s) => s.obsBeat);
  const setObsConfig = useAppStore((s) => s.setObsConfig);

  if (surface === "deskthing") {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-zinc-950 p-4 pb-16 overflow-auto">
        <div className="mb-3 text-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">
            DeskThing Hardware Simulator · 800×480
          </p>
          <p className="text-xs text-zinc-400">
            Click the top chevron or swipe down for Volume &amp; Theme controls · Scroll wheel skips tracks
          </p>
        </div>
        <div className="relative rounded-[30px] border-[10px] border-zinc-800 bg-black shadow-[0_30px_90px_rgba(0,0,0,0.85)] ring-1 ring-white/15">
          <div data-deskthing-screen data-demo-screen className="relative h-[480px] w-[800px] max-w-[calc(100vw-40px)] max-h-[calc(100vh-140px)] overflow-hidden rounded-[20px]">
            <DeskThingPlayer carThing />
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
            Phone preview · 370×740 Portrait
          </p>
          <p className="text-xs text-zinc-400">
            Portrait-first layouts for Android &amp; Mobile Web · Tap the top arrow to switch themes &amp; widgets
          </p>
        </div>
        <div className="relative rounded-[44px] border-[10px] border-zinc-800 bg-black shadow-[0_30px_90px_rgba(0,0,0,0.85)] ring-1 ring-white/15">
          <div data-demo-screen className="relative h-[740px] w-[370px] max-w-[calc(100vw-36px)] max-h-[calc(100vh-140px)] overflow-hidden rounded-[34px]">
            <DeskThingPlayer forcePortrait />
          </div>
        </div>
      </div>
    );
  }

  const layouts = Object.entries(LAYOUT_LABELS).map(([id, label]) => ({ id: id as ObsLayout, label }));
  const themes = Object.entries(THEME_LABELS).map(([id, label]) => ({ id: id as ObsTheme, label }));

  const bgStyles: Record<"stream" | "sunset" | "bright" | "checker", string> = {
    stream:
      "bg-[radial-gradient(circle_at_18%_22%,rgba(56,189,248,0.48),transparent_48%),radial-gradient(circle_at_82%_28%,rgba(168,85,247,0.52),transparent_50%),radial-gradient(circle_at_55%_82%,rgba(16,185,129,0.42),transparent_52%),linear-gradient(135deg,#0f172a_0%,#1e1b4b_50%,#090d16_100%)]",
    sunset:
      "bg-[radial-gradient(circle_at_25%_25%,rgba(251,146,60,0.6),transparent_52%),radial-gradient(circle_at_80%_75%,rgba(236,72,153,0.55),transparent_55%),linear-gradient(135deg,#2e1065_0%,#7c2d12_55%,#1f1235_100%)]",
    bright:
      "bg-[radial-gradient(circle_at_25%_20%,rgba(255,255,255,0.9),transparent_55%),linear-gradient(135deg,#cbd5e1_0%,#e2e8f0_50%,#94a3b8_100%)]",
    checker: "obs-checkerboard bg-zinc-900",
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-between gap-4 bg-zinc-950 p-4 sm:p-6 pb-20 overflow-y-auto">
      <div className="flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-white/10 bg-zinc-900/90 px-4 py-2.5 backdrop-blur-xl">
        <span className="text-xs font-bold uppercase tracking-wider text-primary mr-1">
          OBS Browser Source
        </span>
        {layouts.map((l) => (
          <button
            key={l.id}
            type="button"
            onClick={() => setObsConfig({ obsLayout: l.id })}
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs font-medium cursor-pointer",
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
              "rounded-full border px-2.5 py-1 text-xs font-medium cursor-pointer",
              obsTheme === t.id
                ? "border-primary bg-primary/20 text-white"
                : "border-white/10 text-zinc-400 hover:text-white"
            )}
          >
            {t.label}
          </button>
        ))}
        <span className="mx-1 h-4 w-px bg-white/15" />
        {(
          [
            { id: "stream", label: "Stream scene" },
            { id: "sunset", label: "Sunset" },
            { id: "bright", label: "Bright" },
            { id: "checker", label: "Transparent" },
          ] as const
        ).map((bg) => (
          <button
            key={bg.id}
            type="button"
            onClick={() => setObsBg(bg.id)}
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs font-medium cursor-pointer",
              obsBg === bg.id
                ? "border-primary bg-primary/20 text-white"
                : "border-white/10 text-zinc-400 hover:text-white"
            )}
          >
            {bg.label}
          </button>
        ))}
      </div>

      {/* Simulated 16:9 OBS Stream Canvas */}
      <div
        data-obs-stage
        className={cn(
          "relative flex w-full max-w-4xl flex-1 min-h-[340px] items-center justify-center overflow-hidden rounded-3xl border border-white/15 shadow-[0_28px_80px_rgba(0,0,0,0.75)] p-6",
          bgStyles[obsBg]
        )}
      >
        {obsBg === "stream" && (
          <>
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 opacity-20"
              style={{
                backgroundImage:
                  "linear-gradient(rgba(255,255,255,0.14) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.14) 1px, transparent 1px)",
                backgroundSize: "40px 40px",
              }}
            />
            <div className="pointer-events-none absolute top-4 left-4 flex items-center gap-2 rounded-full bg-black/50 px-3 py-1 text-xs font-bold tracking-wider text-white/90 backdrop-blur-md">
              <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
              LIVE · 1080p 60fps
            </div>
          </>
        )}

        <div className="relative z-10 flex w-full items-center justify-center">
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
            pulse={obsBeat}
            preview
          />
        </div>
      </div>

      <p className="text-xs text-zinc-400">
        A preview of the overlay for OBS. Change its layout, font and animation in Settings, Stream overlay.
      </p>
    </div>
  );
}
