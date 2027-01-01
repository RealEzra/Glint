import { useEffect, useState } from "react";
import { MiniPlayerView } from "@/components/mini/MiniPlayerView";
import { AmbientBackdrop } from "@/components/shared/AmbientBackdrop";
import { Button } from "@/components/ui/button";
import { MINI_SIZES, type Size } from "@/lib/miniWidget";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** The widget in the web demo, on a page standing in for the desktop. */
export function DemoWidget() {
  const layout = useAppStore((s) => s.miniLayout);
  const setMiniMode = useAppStore((s) => s.setMiniMode);
  const coverUrl = usePlayerStore((s) => s.track?.coverUrl);
  const [size, setSize] = useState<Size>(MINI_SIZES[layout].medium);
  useEffect(() => setSize(MINI_SIZES[layout].medium), [layout]);
  const close = () => setMiniMode(false);
  return (
    <main className="relative flex h-full w-full flex-col items-center justify-center gap-4 overflow-hidden bg-background p-4 pb-20 text-foreground">
      <AmbientBackdrop coverUrl={coverUrl} />
      <div
        // A new size replaces what was set by dragging the corner
        key={size.join()}
        className="relative max-h-[80vh] max-w-full shrink-0 resize overflow-hidden rounded-[14px] shadow-2xl"
        style={{ width: size[0], height: size[1] }}
      >
        <MiniPlayerView onExit={close} onOpenGlint={close} onResize={(next) => setSize([...next])} />
      </div>
      <p className="relative max-w-sm text-center text-xs text-foreground/70">
        In the desktop app, this floats over your other windows. Right-click it for layouts and styles, or drag its corner to resize it.
      </p>
      <Button variant="secondary" className="relative" onClick={close}>Back to Glint</Button>
    </main>
  );
}
