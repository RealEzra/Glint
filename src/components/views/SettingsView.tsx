import { useEffect, useMemo, useRef, useState } from "react";
import {
  Archive, AudioWaveform, ChevronLeft, ChevronRight, Keyboard, LayoutTemplate, Lightbulb, type LucideIcon, MessageSquare, Mic2, MonitorSmartphone,
  Palette, PictureInPicture2, Radio, Server, Settings2, Tv, Volume2, Zap,
} from "lucide-react";
import { AppearanceTab } from "@/components/settings/AppearanceTab";
import { BackupTab } from "@/components/settings/BackupTab";
import { ChatTab } from "@/components/settings/ChatTab";
import { CountedAppsCard } from "@/components/settings/CountedAppsCard";
import { DiscordCard } from "@/components/settings/DiscordCard";
import { ImportHistoryCard } from "@/components/settings/ImportHistoryCard";
import { LightsTab } from "@/components/settings/LightsTab";
import { MusicServerCard } from "@/components/settings/MusicServerCard";
import { LayoutOptions, LyricLineOptions, LyricsOptions, MiniWidgetOptions, VisualizerOptions } from "@/components/settings/options";
import { ScrobbleCard } from "@/components/settings/ScrobbleCard";
import { SectionReset, SettingsCard, SettingsPageContext } from "@/components/settings/SettingsCard";
import { ShortcutsCard } from "@/components/settings/ShortcutsCard";
import { SoloistTab } from "@/components/settings/SoloistTab";
import { MeasureCard } from "@/components/settings/MeasureCard";
import { SoundOptions } from "@/components/settings/SoundOptions";
import { SystemTab } from "@/components/settings/SystemTab";
import { TranslationCard } from "@/components/settings/TranslationCard";
import { DeskThingView } from "@/components/views/DeskThingView";
import { ObsStudioView } from "@/components/views/ObsStudioView";
import { SettingsSearch } from "@/components/views/SettingsSearch";
import { useOwnSound } from "@/hooks/useOwnSound";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { recallPage, rememberPage } from "@/hooks/usePageMemory";
import { isAndroidRuntime } from "@/lib/runtime";
import { settingsGroups, settingsPage } from "@/lib/settingsIndex";
import { cn } from "@/lib/utils";
import { type SettingsTab, useAppStore } from "@/store/appStore";
import { canUseServer } from "@/store/serverStore";

const ICONS: Record<SettingsTab, LucideIcon> = {
  appearance: Palette, player: LayoutTemplate, lyrics: Mic2, visualizer: AudioWaveform, sound: Volume2,
  mini: PictureInPicture2, deskthing: MonitorSmartphone, lights: Lightbulb,
  obs: Tv, chat: MessageSquare,
  server: Server, soloist: Zap, sharing: Radio,
  system: Settings2, shortcuts: Keyboard, backup: Archive,
};

/** Below this, the list of pages and the page itself take turns. */
const WIDE = "(min-width: 1024px)";

/** Where someone was, for when they come back to Settings from somewhere else. */
let lastTab: SettingsTab = "appearance";

export function SettingsView({ tab }: { tab?: SettingsTab }) {
  const wide = useMediaQuery(WIDE);
  const route = useAppStore((s) => s.route);
  const navigate = useAppStore((s) => s.navigate);
  const shown = tab ?? (wide ? (recallPage(route)?.settingsTab ?? lastTab) : undefined);
  const heading = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    if (!shown) return;
    lastTab = shown;
    rememberPage(route, { settingsTab: shown });
  }, [route, shown]);

  // The button that opened the page is gone, so the keyboard and screen readers start at its name
  const before = useRef(shown);
  useEffect(() => {
    if (!wide && shown && before.current !== shown) heading.current?.focus({ preventScroll: true });
    before.current = shown;
  }, [shown, wide]);

  const open = (next: SettingsTab) => {
    if (next !== shown) navigate({ type: "settings", tab: next });
  };
  const backToList = () => {
    const { history, historyIndex, goBack } = useAppStore.getState();
    const previous = history[historyIndex - 1];
    if (previous?.type === "settings" && !previous.tab) goBack();
    else navigate({ type: "settings" });
  };

  if (!shown) {
    return (
      <div className="mx-auto max-w-2xl space-y-5 p-4 sm:p-6">
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <SettingsSearch onOpenTab={open} />
        <PageList onOpen={open} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6 lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-8">
      {wide && (
        <div className="sticky top-6 -mb-8 flex max-h-[calc(100dvh-11.5rem)] flex-col gap-3 self-start">
          <SettingsSearch onOpenTab={open} />
          <PageRail shown={shown} onOpen={open} />
        </div>
      )}
      <Page key={shown} id={shown} headingRef={heading} onBack={wide ? undefined : backToList} />
    </div>
  );
}

function usePages() {
  const playsOwnSongs = useOwnSound();
  return useMemo(() => settingsGroups(isAndroidRuntime() ? "android" : "desktop", playsOwnSongs), [playsOwnSongs]);
}

/** The pages beside the one that's open. */
function PageRail({ shown, onOpen }: { shown: SettingsTab; onOpen: (tab: SettingsTab) => void }) {
  const groups = usePages();
  const current = useRef<HTMLButtonElement | null>(null);
  const nav = useRef<HTMLElement | null>(null);
  // Fades the last row out while there are more below it
  const [more, setMore] = useState(false);
  useEffect(() => {
    const list = nav.current;
    if (!list) return;
    const check = () => setMore(list.scrollHeight - list.scrollTop - list.clientHeight > 4);
    const observer = new ResizeObserver(check);
    observer.observe(list);
    list.addEventListener("scroll", check, { passive: true });
    return () => {
      observer.disconnect();
      list.removeEventListener("scroll", check);
    };
  }, []);
  // Only the list scrolls. scrollIntoView would move the page too.
  useEffect(() => {
    const button = current.current;
    const list = nav.current;
    if (!button || !list) return;
    const [b, l] = [button.getBoundingClientRect(), list.getBoundingClientRect()];
    if (b.top < l.top) list.scrollTop -= l.top - b.top;
    else if (b.bottom > l.bottom) list.scrollTop += b.bottom - l.bottom;
  }, [shown]);
  return (
    <nav
      ref={nav}
      aria-label="Settings"
      className={cn("-mx-1 min-h-0 space-y-1.5 overflow-y-auto px-1 pb-1", more && "[mask-image:linear-gradient(to_bottom,black_calc(100%-2.5rem),transparent)]")}
    >
      {groups.map(({ name, pages }) => (
        <div key={name} role="group" aria-label={name}>
          <p aria-hidden className="px-2.5 pb-0.5 text-xs font-medium text-muted-foreground">{name}</p>
          {pages.map((page) => {
            const Icon = ICONS[page.id];
            const active = page.id === shown;
            return (
              <button
                key={page.id}
                ref={active ? current : undefined}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => onOpen(page.id)}
                className={cn(
                  "flex h-7 w-full cursor-pointer pointer-coarse:h-10 items-center gap-2.5 rounded-lg px-2.5 text-left text-sm font-medium transition-colors",
                  active ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                )}
              >
                <Icon aria-hidden className={cn("h-4 w-4 shrink-0", active && "text-primary")} />
                <span className="truncate">{page.name}</span>
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/** The pages on a phone, where each one opens by itself. */
function PageList({ onOpen }: { onOpen: (tab: SettingsTab) => void }) {
  return (
    <nav aria-label="Settings" className="space-y-5">
      {usePages().map(({ name, pages }) => (
        <section key={name} aria-label={name}>
          <h2 className="px-1 pb-1.5 text-xs font-medium text-muted-foreground">{name}</h2>
          <div className="divide-y divide-border/60 overflow-hidden rounded-xl border bg-card">
            {pages.map((page) => {
              const Icon = ICONS[page.id];
              return (
                <button key={page.id} type="button" onClick={() => onOpen(page.id)} className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left hover:bg-accent/60">
                  <Icon aria-hidden className="h-5 w-5 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{page.name}</span>
                    <span className="block text-xs text-muted-foreground">{page.desc}</span>
                  </span>
                  <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </nav>
  );
}

function Page({ id, headingRef, onBack }: { id: SettingsTab; headingRef: React.RefObject<HTMLHeadingElement | null>; onBack?: () => void }) {
  const { name, desc } = settingsPage(id);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const context = useMemo(() => ({ name, actions }), [name, actions]);
  return (
    <div className="min-w-0">
      {onBack && (
        <button type="button" onClick={onBack} className="-ml-1.5 mb-1 flex min-h-9 cursor-pointer items-center gap-1 rounded-lg pr-3 text-sm font-medium text-muted-foreground hover:text-foreground">
          <ChevronLeft aria-hidden className="h-4 w-4" /> Settings
        </button>
      )}
      <header className="mb-5 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold tracking-tight outline-none">{name}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{desc}</p>
        </div>
        <div ref={setActions} className="shrink-0" />
      </header>
      <SettingsPageContext.Provider value={context}>
        <div className="space-y-6"><PageContent id={id} /></div>
      </SettingsPageContext.Provider>
    </div>
  );
}

/** The page can still be open when something else starts to play. */
function SoundPage() {
  if (!useOwnSound()) {
    return (
      <>
        <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">Play a song from your library or music server to change how it sounds. Other apps control their own sound.</p>
        <MeasureCard />
      </>
    );
  }
  return (
    <>
      <SettingsCard icon={Volume2} title="Sound"><SoundOptions /></SettingsCard>
      <MeasureCard />
      <SectionReset section="sound" name="Sound" />
    </>
  );
}

function PageContent({ id }: { id: SettingsTab }) {
  switch (id) {
    case "appearance":
      return <AppearanceTab />;
    case "player":
      return (
        <>
          <SettingsCard icon={LayoutTemplate} title="Player"><LayoutOptions /></SettingsCard>
          <SectionReset section="player" name="Player" />
        </>
      );
    case "lyrics":
      return (
        <>
          <SettingsCard icon={Mic2} title="Lyrics"><LyricsOptions /></SettingsCard>
          <SettingsCard icon={Mic2} title="Single lyric line" desc="Shows only the line being sung, in the mini widget and in every layout except Split Karaoke."><LyricLineOptions /></SettingsCard>
          <TranslationCard />
          <SectionReset section="lyrics" name="Lyrics" />
        </>
      );
    case "visualizer":
      return (
        <>
          <SettingsCard icon={AudioWaveform} title="Visualizer"><VisualizerOptions /></SettingsCard>
          <SectionReset section="visualizer" name="Visualizer" />
        </>
      );
    case "sound":
      return <SoundPage />;
    case "mini":
      return (
        <>
          <SettingsCard icon={PictureInPicture2} title="Mini widget"><MiniWidgetOptions /></SettingsCard>
          <SectionReset section="mini" name="Mini widget" />
        </>
      );
    case "deskthing":
      return <DeskThingView />;
    case "lights":
      return <LightsTab />;
    case "obs":
      return <ObsStudioView />;
    case "chat":
      return <ChatTab />;
    case "server":
      return canUseServer() ? <MusicServerCard /> : null;
    case "soloist":
      return <SoloistTab />;
    case "sharing":
      return (
        <>
          <ScrobbleCard />
          {!isAndroidRuntime() && (
            <>
              <DiscordCard />
              <SectionReset section="sharing" name="Discord" />
            </>
          )}
          <CountedAppsCard />
          <ImportHistoryCard />
        </>
      );
    case "system":
      return <SystemTab />;
    case "shortcuts":
      return (
        <>
          <ShortcutsCard />
          <SectionReset section="shortcuts" name="Shortcut" />
        </>
      );
    case "backup":
      return <BackupTab />;
  }
}
