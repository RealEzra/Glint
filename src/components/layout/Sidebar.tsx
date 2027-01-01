import {
  BarChart3,
  Home,
  Library,
  Lightbulb,
  Maximize2,
  Mic2,
  PictureInPicture2,
  Settings,
  SlidersVertical,
  Sparkles,
  Tv,
  Users,
} from "lucide-react";
import { GlintLogo } from "@/components/shared/GlintLogo";
import { Separator } from "@/components/ui/separator";
import { LIGHT_MODE_LABELS, useLightsToggle } from "@/hooks/useLightsToggle";
import { canPlayLocal, isAndroidRuntime } from "@/lib/runtime";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

export function Sidebar() {
  const route = useAppStore((s) => s.route);
  const navigate = useAppStore((s) => s.navigate);
  const setAmbientOpen = useAppStore((s) => s.setAmbientOpen);
  const setMiniMode = useAppStore((s) => s.setMiniMode);
  const sourceLabel = usePlayerStore((s) => s.sourceLabel);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const { lights, busy: togglingLights, toggle: toggleLights } = useLightsToggle();

  const navItems = [
    { label: "Home", icon: Home, active: route.type === "home", onClick: () => navigate({ type: "home" }) },
    { label: "Karaoke", icon: Mic2, active: route.type === "lyrics", onClick: () => navigate({ type: "lyrics" }) },
    ...(canPlayLocal()
      ? [{ label: "Library", icon: Library, active: route.type === "library", onClick: () => navigate({ type: "library" }) }]
      : []),
    ...(canPlayLocal()
      ? [{ label: "For you", icon: Sparkles, active: route.type === "foryou", onClick: () => navigate({ type: "foryou" }) }]
      : []),
    { label: "Studio", icon: SlidersVertical, active: route.type === "studio" || route.type === "decks", onClick: () => navigate({ type: "studio" }) },
    { label: "Jam", icon: Users, active: route.type === "jam", onClick: () => navigate({ type: "jam" }) },
    { label: "Stats", icon: BarChart3, active: route.type === "stats", onClick: () => navigate({ type: "stats" }) },
    {
      label: "Settings",
      icon: Settings,
      active: route.type === "settings" || route.type === "deskthing",
      onClick: () => navigate({ type: "settings" }),
    },
  ];

  return (
    <aside data-sidebar className="relative z-20 hidden md:flex h-full w-60 shrink-0 flex-col border-r border-border bg-card/55 pt-[var(--safe-top)] backdrop-blur-2xl">
      <div data-tauri-drag-region className="flex h-12 shrink-0 items-center gap-2.5 px-4 select-none">
        {/* Beside the logo, a tap that misses it shouldn't move or maximize the window */}
        <span className="-m-1.5 shrink-0 p-1.5"><GlintLogo tappable size={32} className="rounded-lg shadow-sm" /></span>
        <div className="min-w-0">
          <span className="font-semibold tracking-tight block leading-none">Glint</span>
          <span className="mt-1 block text-xs leading-none text-muted-foreground">Media Player</span>
        </div>
      </div>

      {/* Scrolls in low windows, so the lights and what's playing stay in view */}
      <div className="min-h-0 flex-1 overflow-y-auto pb-1.5">
        <nav aria-label="Main" className="space-y-1 px-2.5 pt-2 pb-3">
          {navItems.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              aria-current={item.active ? "page" : undefined}
              className={cn(
                "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors cursor-pointer",
                item.active
                  ? "bg-accent text-foreground"
                  : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
              )}
            >
              <item.icon className={cn("h-4 w-4", item.active && "text-primary")} />
              {item.label}
            </button>
          ))}
        </nav>

        <Separator />

        <div className="px-4 pt-3 pb-1.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Display modes
          </span>
        </div>

        <div className="space-y-1 px-2.5">
          <button
            type="button"
            onClick={() => setAmbientOpen(true)}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-accent/60 hover:text-foreground transition-colors cursor-pointer"
          >
            <Maximize2 className="h-4 w-4 text-primary" />
            Ambient player
          </button>
          {!isAndroidRuntime() && (
            <button
              type="button"
              onClick={() => setMiniMode(true)}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-accent/60 hover:text-foreground transition-colors cursor-pointer"
            >
              <PictureInPicture2 className="h-4 w-4 text-primary" />
              Mini widget
            </button>
          )}
          {!isAndroidRuntime() && (
            <button
              type="button"
              onClick={() => navigate({ type: "obs" })}
              aria-current={route.type === "obs" ? "page" : undefined}
              className={cn(
                "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors cursor-pointer",
                route.type === "obs"
                  ? "bg-accent text-foreground"
                  : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
              )}
            >
              <Tv className="h-4 w-4 text-primary" />
              Stream overlay
            </button>
          )}
        </div>
      </div>

      <div className="border-t border-border px-2.5 py-2.5 space-y-2">
        {lights && (
          <button
            type="button"
            disabled={togglingLights}
            aria-pressed={lights.enabled}
            title={lights.enabled ? "Turn smart lights off" : "Turn smart lights on"}
            onClick={() => void toggleLights()}
            className={cn(
              "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-60",
              lights.enabled
                ? "bg-primary/15 text-foreground hover:bg-primary/20"
                : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Lightbulb className={cn("h-3.5 w-3.5 shrink-0", lights.enabled ? "text-primary" : "text-muted-foreground")} />
              <span className="truncate">
                Lights · {LIGHT_MODE_LABELS[lights.mode]}
              </span>
            </span>
            <span
              className={cn(
                "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                lights.enabled ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
              )}
            >
              {lights.enabled ? "On" : "Off"}
            </span>
          </button>
        )}
        <div className="flex items-center gap-2 px-1.5 text-xs text-muted-foreground">
          <span
            className={cn(
              "h-2 w-2 shrink-0 rounded-full",
              isPlaying ? "bg-primary animate-pulse" : "bg-muted-foreground/40"
            )}
          />
          <span className="truncate">{/^(Waiting|Listening) for/.test(sourceLabel) ? "Play something in any app" : sourceLabel}</span>
        </div>
      </div>
    </aside>
  );
}
