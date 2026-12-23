import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Maximize2,
  Minus,
  PictureInPicture2,
  Radio,
  Settings,
  Square,
  Tv,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { isAndroidRuntime, isTauriRuntime } from "@/lib/runtime";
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

  const isDesktopTauri = isTauriRuntime() && !isAndroidRuntime();
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (!isDesktopTauri) return;
    const win = getCurrentWindow();
    win.isMaximized().then(setIsMaximized).catch(() => {});
    let unlisten: (() => void) | undefined;
    win
      .onResized(() => {
        win.isMaximized().then(setIsMaximized).catch(() => {});
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, [isDesktopTauri]);

  const handleBarMouseDown = (e: React.MouseEvent) => {
    if (!isDesktopTauri || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, a")) return;
    if (e.detail === 2) {
      getCurrentWindow().toggleMaximize().catch(() => {});
    } else {
      getCurrentWindow().startDragging().catch(() => {});
    }
  };

  return (
    <header
      data-tauri-drag-region
      onMouseDown={handleBarMouseDown}
      className="relative z-20 flex h-[calc(3rem+var(--safe-top))] shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-background/60 px-3 sm:px-4 pt-[var(--safe-top)] backdrop-blur-2xl select-none"
    >
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon-sm" onClick={goBack} disabled={!canGoBack} aria-label="Back">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={goForward} disabled={!canGoForward} aria-label="Forward">
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex items-center gap-1.5">
        <div
          data-tauri-drag-region
          className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-muted/40 px-3 py-1 text-xs text-muted-foreground"
        >
          <Radio className={`h-3.5 w-3.5 ${isPlaying ? "text-primary animate-pulse" : "text-muted-foreground"}`} />
          <span className="max-w-[140px] truncate">{sourceLabel}</span>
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

        {isDesktopTauri && (
          <div className="ml-1 flex items-center gap-0.5 border-l border-white/10 pl-2">
            <button
              type="button"
              aria-label="Minimize window"
              onClick={() => getCurrentWindow().minimize().catch(() => {})}
              className="flex h-7 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-white/10 hover:text-foreground transition-colors cursor-pointer"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label={isMaximized ? "Restore window" : "Maximize window"}
              onClick={() => getCurrentWindow().toggleMaximize().catch(() => {})}
              className="flex h-7 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-white/10 hover:text-foreground transition-colors cursor-pointer"
            >
              {isMaximized ? (
                <Copy className="h-3 w-3 rotate-90" />
              ) : (
                <Square className="h-3 w-3" />
              )}
            </button>
            <button
              type="button"
              aria-label="Close window"
              onClick={() => getCurrentWindow().close().catch(() => {})}
              className="flex h-7 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-rose-500/85 hover:text-white transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
