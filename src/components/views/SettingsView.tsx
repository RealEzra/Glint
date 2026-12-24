import { useEffect, useState } from "react";
import { AudioWaveform, LayoutTemplate, Mic2, MonitorSmartphone, Palette, PictureInPicture2, RotateCcw, Settings2, Tv, Volume2, Zap } from "lucide-react";
import { AppearanceTab } from "@/components/settings/AppearanceTab";
import { LayoutOptions, LyricsOptions, MiniWidgetOptions, VisualizerOptions } from "@/components/settings/options";
import { SectionReset, SettingsCard } from "@/components/settings/SettingsCard";
import { SoundOptions } from "@/components/settings/SoundOptions";
import { SoloistTab } from "@/components/settings/SoloistTab";
import { SystemTab } from "@/components/settings/SystemTab";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DeskThingView } from "@/components/views/DeskThingView";
import { ObsStudioView } from "@/components/views/ObsStudioView";
import { SettingsSearch } from "@/components/views/SettingsSearch";
import { isAndroidRuntime } from "@/lib/runtime";
import { SETTINGS_TAB_NAMES } from "@/lib/settingsIndex";
import { type SettingsTab, useAppStore } from "@/store/appStore";

const TABS: { id: SettingsTab; icon: typeof Palette; desktopOnly?: boolean }[] = [
  { id: "appearance", icon: Palette },
  { id: "player", icon: LayoutTemplate },
  { id: "lyrics", icon: Mic2 },
  { id: "visualizer", icon: AudioWaveform },
  { id: "system", icon: Settings2 },
  { id: "soloist", icon: Zap, desktopOnly: true },
  { id: "obs", icon: Tv, desktopOnly: true },
  { id: "deskthing", icon: MonitorSmartphone, desktopOnly: true },
];

export function SettingsView({ initialTab = "appearance" }: { initialTab?: SettingsTab }) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [confirmReset, setConfirmReset] = useState(false);
  const resetCustomizations = useAppStore((s) => s.resetCustomizations);
  const isAndroid = isAndroidRuntime();
  useEffect(() => setActiveTab(initialTab), [initialTab]);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <Button variant="ghost" size="sm" onClick={() => setConfirmReset(true)}>
          <RotateCcw className="h-3.5 w-3.5" />
          Reset all
        </Button>
      </div>

      <SettingsSearch onOpenTab={setActiveTab} />

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as SettingsTab)} className="space-y-5">
        <TabsList aria-label="Settings" className="flex h-auto w-full flex-wrap justify-start gap-1 rounded-xl">
          {TABS.filter((t) => !(t.desktopOnly && isAndroid)).map(({ id, icon: Icon }) => (
            <TabsTrigger key={id} value={id} className="gap-1.5 px-2.5 py-1.5 text-xs sm:flex-1">
              <Icon aria-hidden className="h-3.5 w-3.5" />
              {SETTINGS_TAB_NAMES[id]}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="appearance" className="space-y-6"><AppearanceTab /></TabsContent>
        <TabsContent value="player" className="space-y-6">
          <SettingsCard icon={Volume2} title="Sound"><SoundOptions /></SettingsCard>
          <SettingsCard icon={LayoutTemplate} title="Player"><LayoutOptions /></SettingsCard>
          {!isAndroid && <SettingsCard icon={PictureInPicture2} title="Mini widget"><MiniWidgetOptions /></SettingsCard>}
          <SectionReset section="player" name="Player" />
        </TabsContent>
        <TabsContent value="lyrics" className="space-y-6">
          <SettingsCard icon={Mic2} title="Lyrics"><LyricsOptions /></SettingsCard>
          <SectionReset section="lyrics" name="Lyrics" />
        </TabsContent>
        <TabsContent value="visualizer" className="space-y-6">
          <SettingsCard icon={AudioWaveform} title="Visualizer"><VisualizerOptions /></SettingsCard>
          <SectionReset section="visualizer" name="Visualizer" />
        </TabsContent>
        <TabsContent value="system" className="space-y-6"><SystemTab /></TabsContent>
        <TabsContent value="soloist" className="space-y-6"><SoloistTab /></TabsContent>
        <TabsContent value="obs"><ObsStudioView embedded /></TabsContent>
        <TabsContent value="deskthing" className="space-y-6"><DeskThingView /></TabsContent>
      </Tabs>

      {confirmReset && (
        <ConfirmDialog
          title="Reset all settings?"
          description="Themes, visualizers you built, overlay settings and your saved Soloist key go back to how they started. Your music, playlists and stats stay."
          action="Reset settings"
          onConfirm={resetCustomizations}
          onClose={() => setConfirmReset(false)}
        />
      )}
    </div>
  );
}
