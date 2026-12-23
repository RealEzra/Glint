import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { InPanel } from "@/components/settings/controls";
import { AccentOptions, CustomThemeOptions, LayoutOptions, LyricsOptions, ThemeOptions, VisualizerOptions } from "@/components/settings/options";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface PlayerThemePanelProps {
  open: boolean;
  onClose: () => void;
  placement?: "bottom-right" | "top-right";
}

const TABS = [
  { id: "layout", label: "Layout" },
  { id: "colors", label: "Colors" },
  { id: "visualizer", label: "Visualizer" },
  { id: "lyrics", label: "Lyrics" },
] as const;

/** Every player setting in one place, beside the player so changes show right away. On phones it's a sheet at the bottom. */
export function PlayerThemePanel({ open, onClose, placement = "bottom-right" }: PlayerThemePanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [tab, setTab] = useState<string>("layout");
  // Once opened, the contents stay so the closing animation has something to show
  const [used, setUsed] = useState(open);
  if (open && !used) setUsed(true);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const openedFrom = document.activeElement as HTMLElement | null;
    panelRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // Only this panel closes, not the player behind it
      e.preventDefault();
      onCloseRef.current();
      openedFrom?.focus({ preventScroll: true });
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || panelRef.current?.contains(target) || target.closest("[data-theme-morph-trigger='true']")) return;
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Player settings"
      tabIndex={-1}
      data-open={open ? "true" : "false"}
      data-placement={placement}
      inert={!open}
      className={`theme-morph-panel solid-panel absolute right-4 z-40 flex max-h-[78vh] w-[400px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden shadow-2xl outline-none ${
        placement === "top-right" ? "top-[calc(100%+10px)] origin-top-right" : "bottom-[calc(100%+12px)] origin-bottom-right"
      } ${open ? "pointer-events-auto" : "pointer-events-none"}`}
    >
      {used && (
        <InPanel.Provider value={true}>
          <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
            <div className="flex shrink-0 items-center gap-2 p-3 pb-2">
              <TabsList className="grid h-9 flex-1 grid-cols-4">
                {TABS.map((t) => <TabsTrigger key={t.id} value={t.id} className="px-1 text-xs">{t.label}</TabsTrigger>)}
              </TabsList>
              <Button aria-label="Close player settings" variant="ghost" size="icon-sm" className="rounded-full" onClick={onClose}><X /></Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
              <TabsContent value="layout" className="mt-2 space-y-5"><LayoutOptions /></TabsContent>
              <TabsContent value="colors" className="mt-2 space-y-5"><ThemeOptions /><AccentOptions /><CustomThemeOptions /></TabsContent>
              <TabsContent value="visualizer" className="mt-2 space-y-5"><VisualizerOptions /></TabsContent>
              <TabsContent value="lyrics" className="mt-2 space-y-5"><LyricsOptions /></TabsContent>
            </div>
          </Tabs>
        </InPanel.Provider>
      )}
    </div>
  );
}
