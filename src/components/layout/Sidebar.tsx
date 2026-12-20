import {
  BarChart3,
  ExternalLink,
  Headphones,
  Home,
  Maximize2,
  Mic2,
  PictureInPicture2,
  Settings,
  Tablet,
  Tv,
} from "lucide-react";
import { Separator } from "@/components/ui/separator";
import { openExternalUrl } from "@/lib/runtime";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";

export function Sidebar() {
  const route = useAppStore((s) => s.route);
  const navigate = useAppStore((s) => s.navigate);
  const setAmbientOpen = useAppStore((s) => s.setAmbientOpen);
  const setMiniMode = useAppStore((s) => s.setMiniMode);

  const navItems = [
    { label: "Companion", icon: Home, active: route.type === "home", onClick: () => navigate({ type: "home" }) },
    { label: "OBS Widget", icon: Tv, active: route.type === "obs", onClick: () => navigate({ type: "obs" }) },
    { label: "DeskThing", icon: Tablet, active: route.type === "deskthing", onClick: () => navigate({ type: "deskthing" }) },
    { label: "Karaoke Lyrics", icon: Mic2, active: route.type === "lyrics", onClick: () => navigate({ type: "lyrics" }) },
    { label: "Wrapped Stats", icon: BarChart3, active: route.type === "stats", onClick: () => navigate({ type: "stats" }) },
    { label: "Settings", icon: Settings, active: route.type === "settings", onClick: () => navigate({ type: "settings" }) },
  ];

  return (
    <aside className="relative z-20 hidden md:flex h-full w-60 shrink-0 flex-col border-r border-white/10 bg-card/55 backdrop-blur-2xl">
      <div className="flex h-14 items-center gap-2.5 px-4">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/15 text-primary">
          <Headphones className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <span className="font-semibold tracking-tight block leading-none">Glint</span>
          <span className="text-[10px] text-muted-foreground">DeskThing &amp; OBS Companion</span>
        </div>
      </div>

      <nav className="space-y-1 px-2.5 pb-3">
        {navItems.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={item.onClick}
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
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Display Modes
        </span>
      </div>

      <div className="space-y-1 px-2.5 flex-1">
        <button
          type="button"
          onClick={() => setAmbientOpen(true)}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-accent/60 hover:text-foreground transition-colors cursor-pointer"
        >
          <Maximize2 className="h-4 w-4 text-primary" />
          Ambient Fullscreen
        </button>
        <button
          type="button"
          onClick={() => setMiniMode(true)}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-accent/60 hover:text-foreground transition-colors cursor-pointer"
        >
          <PictureInPicture2 className="h-4 w-4 text-primary" />
          Mini Glass Widget
        </button>
      </div>

      <div className="border-t px-4 py-2.5">
        <button
          type="button"
          onClick={() => openExternalUrl("https://open.spotify.com")}
          className="flex w-full items-center justify-between text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
        >
          <span>Open Spotify</span>
          <ExternalLink className="h-3 w-3" />
        </button>
      </div>
    </aside>
  );
}
