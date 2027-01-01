import { useState } from "react";
import { Check, Plus, Settings, Wand2, X } from "lucide-react";
import { NameDialog } from "@/components/library/NameDialog";
import { PlayerPanel } from "@/components/player/PlayerPanel";
import { InPanel } from "@/components/settings/controls";
import { AccentOptions, CustomThemeOptions, LayoutOptions, LyricsOptions, ThemeOptions, VisualizerOptions } from "@/components/settings/options";
import { LayoutPreview, ThemePreview } from "@/components/settings/previews";
import { SoundOptions } from "@/components/settings/SoundOptions";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { lookFrom, MAX_LOOKS, sameLook, type SavedLook } from "@/lib/looks";
import { hasDesktopPages, isAndroidRuntime } from "@/lib/runtime";
import { STARTER_LOOKS, type StarterLook } from "@/lib/starterLooks";
import { cn } from "@/lib/utils";
import { type SettingsTab, useAppStore } from "@/store/appStore";
import { useLookStore } from "@/store/lookStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

interface PlayerThemePanelProps {
  open: boolean;
  onClose: () => void;
  placement?: "bottom-right" | "top-right";
}

const TABS = [
  { id: "looks", label: "Looks", page: "appearance" },
  { id: "layout", label: "Layout", page: "player" },
  { id: "colors", label: "Colors", page: "appearance" },
  { id: "visualizer", label: "Visualizer", page: "visualizer" },
  { id: "lyrics", label: "Lyrics", page: "lyrics" },
  { id: "sound", label: "Sound", page: "sound" },
] as const satisfies { id: string; label: string; page: SettingsTab }[];

function PanelLookRow({
  look,
  subtitle,
  inUse,
  previewing,
  onPreview,
  onApply,
}: {
  look: SavedLook;
  subtitle?: string;
  inUse: boolean;
  previewing: boolean;
  onPreview: () => void;
  onApply: () => void;
}) {
  return (
    <li
      className={cn(
        "flex items-center gap-1 rounded-xl border pr-1.5 transition-colors",
        inUse
          ? "border-primary bg-primary/15"
          : previewing
            ? "border-primary/60 bg-primary/10"
            : "border-border/70 hover:border-border"
      )}
    >
      <button
        type="button"
        aria-label={inUse ? `${look.name}, in use` : `Preview ${look.name}`}
        onClick={onPreview}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-xl p-1.5 text-left"
      >
        <span className="grid w-24 shrink-0 grid-cols-2 gap-1">
          <ThemePreview style={look.settings.uiStyle} />
          <LayoutPreview layout={look.settings.widgetLayout} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1 text-xs font-medium">
            <span className="truncate">{look.name}</span>
            {inUse && <Check aria-hidden className="h-3.5 w-3.5 shrink-0 text-primary" />}
          </span>
          {subtitle && <span className="block truncate text-[11px] text-muted-foreground">{subtitle}</span>}
        </span>
      </button>
      <Button
        type="button"
        variant={inUse ? "ghost" : "outline"}
        size="sm"
        className="h-7 shrink-0 px-2 text-xs"
        disabled={inUse}
        aria-label={`Apply ${look.name}`}
        onClick={onApply}
      >
        <Wand2 className="h-3 w-3" />
        {inUse ? "Active" : "Apply"}
      </Button>
    </li>
  );
}

function PanelLooksTab() {
  const looks = useAppStore((s) => s.looks);
  const setLooks = useAppStore((s) => s.setLooks);
  const current = lookFrom(useAppStore(), "Now");
  const { trying, tryLook, use } = useLookStore();
  const [saving, setSaving] = useState(false);

  const renderItem = (look: SavedLook | StarterLook, subtitle?: string) => {
    const inUse = !trying && sameLook(look, current);
    const previewing = Boolean(trying && sameLook(look, trying.look));
    return (
      <PanelLookRow
        key={look.id}
        look={look}
        subtitle={subtitle}
        inUse={inUse}
        previewing={previewing}
        onPreview={() => tryLook(look)}
        onApply={() => use(look)}
      />
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Click a look to preview, or apply it right away.</p>
        <Button
          variant="outline"
          size="sm"
          className="h-7 shrink-0 px-2.5 text-xs"
          disabled={looks.length >= MAX_LOOKS}
          onClick={() => setSaving(true)}
        >
          <Plus className="h-3.5 w-3.5" /> Save current
        </Button>
      </div>

      {looks.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Saved looks</h3>
          <ul className="space-y-1.5">
            {looks.map((look) => renderItem(look, look.author ? `by ${look.author}` : undefined))}
          </ul>
        </section>
      )}

      <section className="space-y-2">
        <h3 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Starter looks</h3>
        <ul className="space-y-1.5">
          {STARTER_LOOKS.map((look) => renderItem(look, look.tagline))}
        </ul>
      </section>

      {saving && (
        <NameDialog
          title="Save current look"
          field="Look name"
          action="Save"
          onSubmit={(name) => {
            const saved = { ...lookFrom(useAppStore.getState(), name), id: `look-${Date.now()}` };
            setLooks([...looks, saved]);
            useMessageStore.getState().show(`Saved “${saved.name}”.`);
          }}
          onClose={() => setSaving(false)}
        />
      )}
    </div>
  );
}

/** The most used player settings in one place, beside the player so changes show right away. On phones it's a sheet at the bottom. */
export function PlayerThemePanel({ open, onClose, placement }: PlayerThemePanelProps) {
  const [chosen, setTab] = useState<string>("layout");
  // Other apps control their own sound
  const playsOwnSongs = usePlayerStore((s) => s.localActive);
  const tabs = TABS.filter((t) => t.id !== "sound" || playsOwnSongs);
  const tab = tabs.some((t) => t.id === chosen) ? chosen : "layout";
  const openSettings = () => {
    onClose();
    const { navigate, setAmbientOpen } = useAppStore.getState();
    setAmbientOpen(false);
    navigate({ type: "settings", tab: TABS.find((t) => t.id === tab)!.page });
  };
  return (
    <PlayerPanel label="Theme and layout" open={open} onClose={onClose} placement={placement}>
      <InPanel.Provider value={true}>
        <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center gap-2 p-3 pb-2">
            <TabsList className="flex h-9 flex-1 items-center justify-between overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {tabs.map((t) => (
                <TabsTrigger key={t.id} value={t.id} className="flex-1 px-1.5 text-[11px] sm:text-xs">
                  {t.label}
                </TabsTrigger>
              ))}
            </TabsList>
            <Button aria-label="Close theme and layout" variant="ghost" size="icon-sm" className="shrink-0 rounded-full" onClick={onClose}><X /></Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
            <TabsContent value="looks" className="mt-2"><PanelLooksTab /></TabsContent>
            <TabsContent value="layout" className="mt-2 space-y-5"><LayoutOptions /></TabsContent>
            <TabsContent value="colors" className="mt-2 space-y-5"><ThemeOptions /><AccentOptions /><CustomThemeOptions /></TabsContent>
            <TabsContent value="visualizer" className="mt-2 space-y-5"><VisualizerOptions /></TabsContent>
            <TabsContent value="lyrics" className="mt-2 space-y-5"><LyricsOptions /></TabsContent>
            <TabsContent value="sound" className="mt-2 space-y-5 [&_.gap-x-4]:grid-cols-2!">
              <SoundOptions />
            </TabsContent>
          </div>
          {/* A phone or browser that only controls Glint has no Settings page */}
          {(hasDesktopPages() || isAndroidRuntime()) && (
            <div className="shrink-0 border-t border-border/60 p-2">
              <Button variant="ghost" size="sm" className="w-full" onClick={openSettings}><Settings /> All settings</Button>
            </div>
          )}
        </Tabs>
      </InPanel.Provider>
    </PlayerPanel>
  );
}
