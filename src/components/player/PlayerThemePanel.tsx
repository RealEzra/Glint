import { useState } from "react";
import { X } from "lucide-react";
import { PlayerPanel } from "@/components/player/PlayerPanel";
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
export function PlayerThemePanel({ open, onClose, placement }: PlayerThemePanelProps) {
  const [tab, setTab] = useState<string>("layout");
  return (
    <PlayerPanel label="Player settings" open={open} onClose={onClose} placement={placement}>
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
    </PlayerPanel>
  );
}
