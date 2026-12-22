import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  PictureInPicture2,
  Radio,
  Settings,
  Tv,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { isAndroidRuntime } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

export function TopBar() {
  const navigate = useAppStore((s) => s.navigate);
  const goBack = useAppStore((s) => s.goBack);
  const goForward = useAppStore((s) => s.goForward);
  const canGoBack = useAppStore((s) => s.canGoBack());
  const canGoForward = useAppStore((s) => s.canGoForward());
  const setAmbientOpen = useAppStore((s) => s.setAmbientOpen);
  const setMiniMode = useAppStore((s) => s.setMiniMode);

  const sourceLabel = usePlayerStore((s) => s.sourceLabel);
  const isPlaying = usePlayerStore((s) => s.isPlaying);

  return (
    <header className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-background/55 px-4 backdrop-blur-2xl">
      <div className="flex items-center gap-1.5">
        <Button variant="ghost" size="icon-sm" onClick={goBack} disabled={!canGoBack} aria-label="Back">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={goForward} disabled={!canGoForward} aria-label="Forward">
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex items-center gap-2">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-muted/40 px-3 py-1 text-xs text-muted-foreground">
          <Radio className={`h-3.5 w-3.5 ${isPlaying ? "text-primary animate-pulse" : "text-muted-foreground"}`} />
          <span className="max-w-[160px] truncate">{sourceLabel}</span>
        </div>

        {!isAndroidRuntime() && (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => navigate({ type: "obs" })}
              title="OBS Widget Studio"
            >
              <Tv className="h-4 w-4" />
            </Button>

            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setMiniMode(true)}
              title="Mini Glass Widget"
              className="hidden sm:inline-flex"
            >
              <PictureInPicture2 className="h-4 w-4" />
            </Button>
          </>
        )}

        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => setAmbientOpen(true)}
          title="Ambient Fullscreen"
        >
          <Maximize2 className="h-4 w-4" />
        </Button>

        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => navigate({ type: "settings" })}
          title="Settings"
        >
          <Settings className="h-4 w-4" />
        </Button>
      </div>
    </header>
  );
}
