import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopBar } from "@/components/layout/TopBar";
import { MobileNav } from "@/components/layout/MobileNav";
import { PlayerBar } from "@/components/player/PlayerBar";
import { AmbientNowPlaying } from "@/components/player/AmbientNowPlaying";
import { MiniPlayerView } from "@/components/player/MiniPlayerView";
import { ObsWidgetRenderer } from "@/components/obs/ObsWidgetRenderer";
import { DeskThingPlayer } from "@/components/deskthing/DeskThingPlayer";
import { HomeView } from "@/components/views/HomeView";
import { ObsStudioView } from "@/components/views/ObsStudioView";
import { DeskThingView } from "@/components/views/DeskThingView";
import { LyricsView } from "@/components/views/LyricsView";
import { StatsView } from "@/components/views/StatsView";
import { SettingsView } from "@/components/views/SettingsView";
import {
  attachQueryCachePersistence,
  hydrateQueryCache,
} from "@/lib/cache/queryCachePersistence";
import { isTauriRuntime } from "@/lib/runtime";
import { applyDynamicAlbumColor, extractDominantColor } from "@/lib/theme/dynamicColor";
import {
  ACCENT_PRESETS,
  type ObsAlign,
  type ObsAnimation,
  type ObsFont,
  type ObsLayout,
  type ObsTheme,
  useAppStore,
} from "@/store/appStore";
import { useExtrasStore } from "@/store/extrasStore";
import { usePlayerStore } from "@/store/playerStore";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: 1000 * 60 * 60 * 24 * 14,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

attachQueryCachePersistence(queryClient);

function MainShell() {
  const route = useAppStore((s) => s.route);
  const miniMode = useAppStore((s) => s.miniMode);
  const setMiniMode = useAppStore((s) => s.setMiniMode);
  const uiStyle = useAppStore((s) => s.uiStyle);
  const dynamicColors = useAppStore((s) => s.dynamicColors);
  const adaptiveControls = useAppStore((s) => s.adaptiveControls);
  const theme = useAppStore((s) => s.theme);
  const accent = useAppStore((s) => s.accent);
  const customTheme = useAppStore((s) => s.customTheme);
  const activeAccentHex = useAppStore((s) => s.activeAccentHex);
  const setActiveAccentHex = useAppStore((s) => s.setActiveAccentHex);
  const soloistEnabled = useAppStore((s) => s.soloistEnabled);
  const soloistWsUrl = useAppStore((s) => s.soloistWsUrl);

  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentLyric = usePlayerStore((s) => s.currentLyric);
  const nextLyric = usePlayerStore((s) => s.nextLyric);
  const startNativeWatcher = usePlayerStore((s) => s.startNativeWatcher);
  const tickProgress = usePlayerStore((s) => s.tickProgress);
  const connectSoloist = usePlayerStore((s) => s.connectSoloist);
  const disconnectSoloist = usePlayerStore((s) => s.disconnectSoloist);

  // Connect to official Spotify Soloist local WebSocket when enabled
  useEffect(() => {
    if (!soloistEnabled) {
      disconnectSoloist();
      return;
    }
    connectSoloist(soloistWsUrl);
    return () => {
      disconnectSoloist();
    };
  }, [soloistEnabled, soloistWsUrl, connectSoloist, disconnectSoloist]);

  // Dynamic OKLCH album-art color extraction
  useEffect(() => {
    let cancelled = false;
    const isDark = theme === "dark";

    const restorePreset = () => {
      const preset = ACCENT_PRESETS.find((p) => p.id === accent) ?? ACCENT_PRESETS[0];
      const root = document.documentElement;
      root.style.setProperty("--accent-hue", String(preset.hue));
      root.style.setProperty("--primary", isDark ? preset.darkPrimary : preset.lightPrimary);
      root.style.setProperty("--primary-foreground", isDark ? preset.darkForeground : preset.lightForeground);
      root.style.setProperty("--ring", isDark ? preset.darkPrimary : preset.lightPrimary);
      setActiveAccentHex(preset.swatch);
    };

    if (customTheme.enabled && /^#[0-9a-fA-F]{6}$/.test(customTheme.accentHex)) {
      setActiveAccentHex(customTheme.accentHex);
      return;
    }

    const shouldExtract =
      Boolean(track?.coverUrl) &&
      ((uiStyle === "material" && dynamicColors) || (uiStyle !== "material" && adaptiveControls));

    if (shouldExtract && track?.coverUrl) {
      extractDominantColor(track.coverUrl).then((color) => {
        if (cancelled) return;
        if (color !== null) {
          applyDynamicAlbumColor(color, isDark);
          setActiveAccentHex(color.hex);
        } else {
          restorePreset();
        }
      });
    } else {
      restorePreset();
    }

    return () => {
      cancelled = true;
    };
  }, [uiStyle, dynamicColors, adaptiveControls, customTheme.enabled, customTheme.accentHex, track?.coverUrl, theme, accent, setActiveAccentHex]);

  // Push live lyric line & accent hex to Rust local HTTP server (for OBS & DeskThing)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    invoke("sync_overlay_meta", {
      currentLyric,
      nextLyric,
      accentHex: activeAccentHex,
      uiStyle,
    }).catch(() => {});
  }, [currentLyric, nextLyric, activeAccentHex, uiStyle]);

  // Native media watcher + 1s local timers (Sleep, A-B Loop, Pomodoro)
  useEffect(() => {
    const stopWatcher = startNativeWatcher();
    const tickInterval = window.setInterval(() => {
      tickProgress();
      const player = usePlayerStore.getState();
      const extras = useExtrasStore.getState();
      const t = player.track;

      if (
        player.isPlaying &&
        t &&
        extras.loopTrackId === t.id &&
        extras.loopA !== null &&
        extras.loopB !== null &&
        player.progressMs >= extras.loopB
      ) {
        player.seek(extras.loopA);
      }

      if (extras.sleepEndsAt && Date.now() >= extras.sleepEndsAt) {
        if (player.isPlaying) player.togglePlay();
        extras.cancelSleepTimer();
      } else if (extras.sleepEndOfTrack && player.isPlaying && t) {
        if (t.durationMs - player.progressMs <= 1500) {
          player.togglePlay();
          extras.cancelSleepTimer();
        }
      }

      const pomoDone = extras.tickPomodoro();
      if (pomoDone && extras.pomodoroAutoPause && player.isPlaying) {
        player.togglePlay();
      }
    }, 1000);

    return () => {
      stopWatcher();
      window.clearInterval(tickInterval);
    };
  }, [startNativeWatcher, tickProgress]);

  // Local Wrapped play logger (>= 20s)
  const loggedTrackRef = useRef<string | null>(null);
  useEffect(() => {
    if (!track || !isPlaying) return;
    if (loggedTrackRef.current === track.id) return;

    const timer = window.setTimeout(() => {
      const current = usePlayerStore.getState();
      if (current.isPlaying && current.track?.id === track.id) {
        loggedTrackRef.current = track.id;
        useExtrasStore.getState().recordPlay({
          trackId: track.id,
          name: track.title,
          artist: track.artist,
          albumArt: track.coverUrl ?? undefined,
          durationMs: track.durationMs,
          playedAt: Date.now(),
        });
      }
    }, 20_000);

    return () => window.clearTimeout(timer);
  }, [track?.id, isPlaying]);

  // Tauri global hotkey sync
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | null = null;
    listen<string>("glint-global-hotkey", () => {
      void usePlayerStore.getState().syncNativeSession();
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (isTyping || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === " ") {
        e.preventDefault();
        usePlayerStore.getState().togglePlay();
      } else if (e.key.toLowerCase() === "l") {
        const s = useAppStore.getState();
        if (s.route.type === "lyrics") s.goBack();
        else s.navigate({ type: "lyrics" });
      } else if (e.key.toLowerCase() === "f") {
        const s = useAppStore.getState();
        s.setAmbientOpen(!s.ambientOpen);
      } else if (e.key.toLowerCase() === "m") {
        usePlayerStore.getState().toggleMute();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (miniMode) {
    return <MiniPlayerView onExit={() => setMiniMode(false)} />;
  }

  const renderView = () => {
    switch (route.type) {
      case "obs":
        return <ObsStudioView />;
      case "deskthing":
        return <DeskThingView />;
      case "lyrics":
        return <LyricsView />;
      case "stats":
        return <StatsView />;
      case "settings":
        return <SettingsView />;
      default:
        return <HomeView />;
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-background text-foreground">
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <TopBar />
          <ScrollArea className="flex-1">
            <main className="min-h-full pb-8">{renderView()}</main>
          </ScrollArea>
        </div>
      </div>

      <PlayerBar />
      <MobileNav />
      <AmbientNowPlaying />
    </div>
  );
}

function StandaloneObsMode() {
  const params = new URLSearchParams(window.location.search);
  const layout = (params.get("layout") as ObsLayout) || "glass-pill";
  const theme = (params.get("theme") as ObsTheme) || "glass";
  const font = (params.get("font") as ObsFont) || "system";
  const animation = (params.get("anim") as ObsAnimation) || "slide-up";
  const autoHide = params.get("autohide") !== "0";
  const showLyrics = params.get("lyrics") !== "0";
  const showEq = params.get("eq") !== "0";
  const showProgress = params.get("progress") !== "0";
  const showAlbum = params.get("album") === "1";
  const showTimestamps = params.get("time") === "1";
  const showCover = params.get("cover") !== "0";
  const flip = params.get("flip") === "1";
  const glow = params.get("glow") !== "0";
  const scale = Math.max(0.7, Math.min(1.5, Number(params.get("scale") || "1") || 1));
  const opacity = Math.max(0, Math.min(1, Number(params.get("opacity") ?? "0.84")));
  const radius = Math.max(0, Math.min(36, Number(params.get("radius") ?? "20")));
  const accentOverride = params.get("accent") || "";
  const align = (params.get("align") as ObsAlign) || "left";

  useEffect(() => {
    document.documentElement.classList.add("obs-transparent");
    return () => document.documentElement.classList.remove("obs-transparent");
  }, []);

  return (
    <div className="flex h-full w-full items-center bg-transparent">
      <ObsWidgetRenderer
        layout={layout}
        theme={theme}
        font={font}
        animation={animation}
        autoHide={autoHide}
        showLyrics={showLyrics}
        showEq={showEq}
        showProgress={showProgress}
        showAlbum={showAlbum}
        showTimestamps={showTimestamps}
        showCover={showCover}
        flip={flip}
        glow={glow}
        scale={scale}
        opacity={opacity}
        radius={radius}
        accentOverride={accentOverride}
        align={align}
      />
    </div>
  );
}

function StandaloneDeskThingMode() {
  const soloistEnabled = useAppStore((s) => s.soloistEnabled);
  const soloistWsUrl = useAppStore((s) => s.soloistWsUrl);
  const uiStyle = useAppStore((s) => s.uiStyle);
  const dynamicColors = useAppStore((s) => s.dynamicColors);
  const adaptiveControls = useAppStore((s) => s.adaptiveControls);
  const theme = useAppStore((s) => s.theme);
  const accent = useAppStore((s) => s.accent);
  const customTheme = useAppStore((s) => s.customTheme);
  const setActiveAccentHex = useAppStore((s) => s.setActiveAccentHex);

  const track = usePlayerStore((s) => s.track);
  const connectSoloist = usePlayerStore((s) => s.connectSoloist);
  const disconnectSoloist = usePlayerStore((s) => s.disconnectSoloist);
  const tickProgress = usePlayerStore((s) => s.tickProgress);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const previousTrack = usePlayerStore((s) => s.previousTrack);

  useEffect(() => {
    if (!soloistEnabled) return;
    connectSoloist(soloistWsUrl);
    return () => disconnectSoloist();
  }, [soloistEnabled, soloistWsUrl, connectSoloist, disconnectSoloist]);

  useEffect(() => {
    const id = window.setInterval(() => tickProgress(), 1000);
    return () => window.clearInterval(id);
  }, [tickProgress]);

  // Dynamic OKLCH album-art color extraction in standalone DeskThing mode
  useEffect(() => {
    let cancelled = false;
    const isDark = theme === "dark";
    const restorePreset = () => {
      const preset = ACCENT_PRESETS.find((p) => p.id === accent) ?? ACCENT_PRESETS[0];
      const root = document.documentElement;
      root.style.setProperty("--accent-hue", String(preset.hue));
      root.style.setProperty("--primary", isDark ? preset.darkPrimary : preset.lightPrimary);
      root.style.setProperty("--primary-foreground", isDark ? preset.darkForeground : preset.lightForeground);
      root.style.setProperty("--ring", isDark ? preset.darkPrimary : preset.lightPrimary);
      setActiveAccentHex(preset.swatch);
    };

    if (customTheme.enabled && /^#[0-9a-fA-F]{6}$/.test(customTheme.accentHex)) {
      setActiveAccentHex(customTheme.accentHex);
      return;
    }

    const shouldExtract =
      Boolean(track?.coverUrl) &&
      ((uiStyle === "material" && dynamicColors) || (uiStyle !== "material" && adaptiveControls));

    if (shouldExtract && track?.coverUrl) {
      extractDominantColor(track.coverUrl).then((color) => {
        if (cancelled) return;
        if (color !== null) {
          applyDynamicAlbumColor(color, isDark);
          setActiveAccentHex(color.hex);
        } else {
          restorePreset();
        }
      });
    } else {
      restorePreset();
    }
    return () => {
      cancelled = true;
    };
  }, [uiStyle, dynamicColors, adaptiveControls, customTheme.enabled, customTheme.accentHex, track?.coverUrl, theme, accent, setActiveAccentHex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowRight") {
        nextTrack();
      } else if (e.key === "ArrowLeft") {
        previousTrack();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePlay, nextTrack, previousTrack]);

  return <DeskThingPlayer />;
}

function isCarThingViewport(): boolean {
  return window.innerWidth === 800 && window.innerHeight === 480;
}

export default function App() {
  const [ready, setReady] = useState(false);
  const modeParam = new URLSearchParams(window.location.search).get("mode");
  const [autoDeskThing, setAutoDeskThing] = useState(() => isCarThingViewport());

  useEffect(() => {
    const onResize = () => setAutoDeskThing(isCarThingViewport());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    hydrateQueryCache(queryClient).finally(() => setReady(true));
  }, []);

  if (!ready) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-background text-sm text-muted-foreground">
        Loading Glint Companion...
      </div>
    );
  }

  const effectiveMode =
    modeParam ?? (autoDeskThing ? "deskthing" : null);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={300}>
        {effectiveMode === "obs" ? (
          <StandaloneObsMode />
        ) : effectiveMode === "deskthing" ? (
          <StandaloneDeskThingMode />
        ) : (
          <MainShell />
        )}
      </TooltipProvider>
    </QueryClientProvider>
  );
}
