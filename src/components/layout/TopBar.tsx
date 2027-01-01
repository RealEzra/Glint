import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Minus,
  Radio,
  Square,
  X,
} from "lucide-react";
import { SearchButton } from "@/components/layout/SearchDialog";
import { Button } from "@/components/ui/button";
import { isAndroidRuntime, isTauriRuntime } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

export function TopBar() {
  const goBack = useAppStore((s) => s.goBack);
  const goForward = useAppStore((s) => s.goForward);
  const canGoBack = useAppStore((s) => s.canGoBack());
  const canGoForward = useAppStore((s) => s.canGoForward());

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
      data-top-bar
      data-tauri-drag-region
      onMouseDown={handleBarMouseDown}
      className="relative z-20 flex h-[calc(3rem+var(--safe-top))] shrink-0 items-center justify-between gap-3 border-b border-border bg-background/60 px-3 sm:px-4 pt-[var(--safe-top)] backdrop-blur-2xl select-none"
    >
      <div className="flex items-center gap-1 md:flex-1">
        <Button variant="ghost" size="icon-sm" onClick={goBack} disabled={!canGoBack} aria-label="Back">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={goForward} disabled={!canGoForward} aria-label="Forward">
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>

      <div data-tauri-drag-region className="hidden min-w-0 flex-[2] justify-center md:flex">
        <SearchButton />
      </div>

      <div className="flex min-w-0 items-center justify-end gap-1.5 md:flex-1">
        <div className="md:hidden"><SearchButton /></div>
        <div
          data-tauri-drag-region
          className="inline-flex md:hidden items-center gap-1.5 rounded-full border border-border bg-muted/40 px-3 py-1 text-xs text-muted-foreground"
        >
          <Radio className={`h-3.5 w-3.5 ${isPlaying ? "text-primary" : "text-muted-foreground"}`} />
          <span className="max-w-[140px] truncate">{sourceLabel}</span>
        </div>

        {isDesktopTauri && (
          <div className="ml-1 flex items-center gap-0.5 border-l border-border pl-2 md:ml-0 md:border-l-0 md:pl-0">
            <button
              type="button"
              aria-label="Minimize window"
              onClick={() => getCurrentWindow().minimize().catch(() => {})}
              className="flex h-7 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label={isMaximized ? "Restore window" : "Maximize window"}
              onClick={() => getCurrentWindow().toggleMaximize().catch(() => {})}
              className="flex h-7 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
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
