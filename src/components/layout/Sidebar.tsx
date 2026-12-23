import {
  BarChart3,
  Home,
  Library,
  Maximize2,
  Mic2,
  PictureInPicture2,
  Settings,
  Tv,
} from "lucide-react";
import { GlintLogo } from "@/components/shared/GlintLogo";
import { Separator } from "@/components/ui/separator";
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

  const navItems = [
    { label: "Home", icon: Home, active: route.type === "home", onClick: () => navigate({ type: "home" }) },
    { label: "Lyrics", icon: Mic2, active: route.type === "lyrics", onClick: () => navigate({ type: "lyrics" }) },
    ...(canPlayLocal()
      ? [{ label: "Library", icon: Library, active: route.type === "library", onClick: () => navigate({ type: "library" }) }]
      : []),
    { label: "Stats", icon: BarChart3, active: route.type === "stats", onClick: () => navigate({ type: "stats" }) },
    {
      label: "Settings",
      icon: Settings,
      active: route.type === "settings" || route.type === "obs" || route.type === "deskthing",
      onClick: () => navigate({ type: "settings" }),
    },
  ];

  return (
    <aside className="relative z-20 hidden md:flex h-full w-60 shrink-0 flex-col border-r border-white/10 bg-card/55 pt-[var(--safe-top)] backdrop-blur-2xl">
      <div data-tauri-drag-region className="flex h-12 shrink-0 items-center gap-2.5 px-4 select-none">
        <GlintLogo size={32} className="shrink-0 rounded-lg shadow-sm" />
        <div className="min-w-0">
          <span className="font-semibold tracking-tight block leading-none">Glint</span>
          <span className="mt-1 block text-xs leading-none text-muted-foreground">Media Player</span>
        </div>
      </div>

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

      <div className="space-y-1 px-2.5 flex-1">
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
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-accent/60 hover:text-foreground transition-colors cursor-pointer"
          >
            <Tv className="h-4 w-4 text-primary" />
            Stream overlay
          </button>
        )}
      </div>

      <div className="border-t px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span
            className={cn(
              "h-2 w-2 shrink-0 rounded-full",
              isPlaying ? "bg-primary animate-pulse" : "bg-muted-foreground/40"
            )}
          />
          <span className="truncate">{sourceLabel}</span>
        </div>
      </div>
    </aside>
  );
}
