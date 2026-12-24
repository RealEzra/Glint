import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { relaunch } from "@tauri-apps/plugin-process";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopBar } from "@/components/layout/TopBar";
import { MobileNav } from "@/components/layout/MobileNav";
import { PlayerBar } from "@/components/player/PlayerBar";
import { AmbientNowPlaying } from "@/components/player/AmbientNowPlaying";
import { DemoWidget } from "@/components/mini/DemoWidget";
import { MiniPlayerView } from "@/components/mini/MiniPlayerView";
import { ShareFavoriteWithWidget } from "@/components/library/usePlayingFavorite";
import { ObsWidgetRenderer } from "@/components/obs/ObsWidgetRenderer";
import { DeskThingPlayer } from "@/components/deskthing/DeskThingPlayer";
import { DemoDeviceStage, DemoSwitcher, type DemoSurface } from "@/components/demo/DemoSwitcher";
import { HomeView } from "@/components/views/HomeView";
import { useScrollMemory } from "@/hooks/usePageMemory";
import { LibraryView } from "@/components/views/LibraryView";
import { LyricsView } from "@/components/views/LyricsView";
import { StatsView } from "@/components/views/StatsView";
import { SettingsView } from "@/components/views/SettingsView";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { WhatsNew } from "@/components/shared/ChangelogDialog";
import { NowPlayingStatus } from "@/components/shared/NowPlayingStatus";
import { startDiscordStatus } from "@/lib/discordStatus";
import { applyShortcuts } from "@/components/settings/ShortcutsCard";
import { buildGlintLogoSvgString } from "@/components/shared/GlintLogo";
import { useAndroidBack } from "@/hooks/useAndroidBack";
import { useAndroidDock } from "@/hooks/useAndroidDock";
import { useListeningLog } from "@/hooks/useListeningLog";
import { useShareLyrics } from "@/hooks/useLyrics";
import { useOverlayLyrics } from "@/hooks/useOverlayLyrics";
import { useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import {
  attachQueryCachePersistence,
  hydrateQueryCache,
} from "@/lib/cache/queryCachePersistence";
import { buildDemoListeningHistory } from "@/lib/demo/demoData";
import { isKeyTaken } from "@/lib/playerKeys";
import { canPlayLocal, getAndroidBridge, isAndroidRuntime, isDemoMode, isMainWindow, isMiniWindow, isTauriRuntime } from "@/lib/runtime";
import { textOnCss } from "@/lib/theme/contrast";
import { applyDynamicAlbumColor, extractDominantColor } from "@/lib/theme/dynamicColor";
import {
  ACCENT_PRESETS,
  type ObsAlign,
  type ObsAnimation,
  type ObsFont,
  type ObsLayout,
  type ObsTheme,
  shownUiStyle,
  useAppStore,
} from "@/store/appStore";
import { useExtrasStore } from "@/store/extrasStore";
import { useLibraryStore } from "@/store/libraryStore";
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

const UPDATE_CHECK_MS = 6 * 60 * 60 * 1000;
const UPDATE_RETRY_MS = 15 * 60 * 1000;

/** Lets the website link to one part of the demo, such as ?view=library. */
function demoViewParam(): string | null {
  const params = new URLSearchParams(window.location.search);
  return params.get("view") ?? params.get("mode");
}

function MainShell() {
  const demoMode = isDemoMode();
  const isWebCompanion = !isTauriRuntime() && !demoMode;
  const route = useAppStore((s) => s.route);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  useScrollMemory(scrollRef, route);
  const ambientOpen = useAppStore((s) => s.ambientOpen);
  const setAmbientOpen = useAppStore((s) => s.setAmbientOpen);
  const miniMode = useAppStore((s) => s.miniMode);
  const [demoSurface, setDemoSurface] = useState<DemoSurface>(() => {
    const view = demoViewParam();
    return view === "deskthing" || view === "mobile" || view === "obs" ? view : "desktop";
  });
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
  const enableDevUpdates = useAppStore((s) => s.enableDevUpdates);
  const appIcon = useAppStore((s) => s.appIcon);
  const appIconUseThemeColor = useAppStore((s) => s.appIconUseThemeColor);
  const appIconColor = useAppStore((s) => s.appIconColor);

  // Android: hide the system bars, or keep their icons readable against the theme when they're shown
  const androidFullscreen = useAppStore((s) => s.androidFullscreen);
  useEffect(() => {
    getAndroidBridge()?.setFullscreen?.(androidFullscreen, theme === "light");
  }, [androidFullscreen, theme]);

  useAndroidDock();
  useAndroidBack();

  // Keep browser favicon, desktop taskbar/tray icon, and Android launcher icon synced with chosen Glint logo & color
  const lastAndroidIconRef = useRef<string | null>(null);
  useEffect(() => {
    const hex = appIconUseThemeColor ? activeAccentHex : appIconColor;
    const svg = buildGlintLogoSvgString(appIcon, hex);
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    let link = document.querySelector<HTMLLinkElement>("link[rel~='icon']");
    if (!link) {
      link = document.createElement("link");
      link.rel = "icon";
      document.head.appendChild(link);
    }
    link.type = "image/svg+xml";
    link.href = dataUrl;

    // Android: switch native launcher icon alias when icon style changes
    const androidBridge = getAndroidBridge();
    if (androidBridge && lastAndroidIconRef.current !== appIcon) {
      lastAndroidIconRef.current = appIcon;
      androidBridge.setAppIcon?.(appIcon);
      return;
    }

    // Desktop (Windows / Linux / macOS): rasterize live colored SVG to 128x128 RGBA and update taskbar + tray icon
    if (!isTauriRuntime() || isAndroidRuntime()) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
      const blobUrl = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(blobUrl);
        if (cancelled) return;
        try {
          const size = 128;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d");
          if (!ctx) return;
          ctx.clearRect(0, 0, size, size);
          ctx.drawImage(img, 0, 0, size, size);
          const rgba = Array.from(ctx.getImageData(0, 0, size, size).data);
          invoke("set_app_icon", { rgba, width: size, height: size }).catch(() => {});
        } catch {
          // ignore canvas errors
        }
      };
      img.onerror = () => URL.revokeObjectURL(blobUrl);
      img.src = blobUrl;
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [appIcon, appIconUseThemeColor, appIconColor, activeAccentHex]);

  const track = usePlayerStore((s) => s.track);
  const currentLyric = usePlayerStore((s) => s.currentLyric);
  const nextLyric = usePlayerStore((s) => s.nextLyric);
  const startNativeWatcher = usePlayerStore((s) => s.startNativeWatcher);
  const tickProgress = usePlayerStore((s) => s.tickProgress);
  const connectSoloist = usePlayerStore((s) => s.connectSoloist);
  const disconnectSoloist = usePlayerStore((s) => s.disconnectSoloist);

  // Auto-start managed Spotify Soloist binary on desktop launch when configured
  const autoStartAttemptedRef = useRef(false);
  useEffect(() => {
    if (!isTauriRuntime() || isAndroidRuntime() || autoStartAttemptedRef.current) return;
    const s = useAppStore.getState();
    if (!s.soloistAutoStart || !s.soloistRememberKey || !s.soloistApiKey.trim()) return;
    autoStartAttemptedRef.current = true;
    invoke<{ installed: boolean; running: boolean; expired: boolean }>("get_soloist_status")
      .then((status) => {
        if (status.installed && !status.running && !status.expired) {
          return invoke("start_soloist", {
            apiKey: s.soloistApiKey.trim(),
            deviceName: s.soloistDeviceName || "Glint",
            wsAddr: s.soloistWsUrl || "ws://127.0.0.1:9090",
          }).then(() => {
            if (s.soloistEnabled) {
              window.setTimeout(() => usePlayerStore.getState().connectSoloist(s.soloistWsUrl), 700);
            }
          });
        }
      })
      .catch(() => {
        // ignore if Soloist is not installed or unavailable
      });
  }, []);

  useEffect(() => {
    const s = useAppStore.getState();
    if (isMainWindow() && s.miniAtStart) s.setMiniMode(true);
  }, []);

  // Load the saved music library, then look for new files
  useEffect(() => {
    if (!canPlayLocal()) return;
    void useLibraryStore.getState().init();
    void usePlayerStore.getState().findSavedQueue();
  }, []);

  // Initialize Web Demo Mode (seed realistic stats history + start simulated audio FFT)
  useEffect(() => {
    if (!demoMode) return;
    if (useExtrasStore.getState().listeningHistory.length === 0) {
      const seed = buildDemoListeningHistory();
      useExtrasStore.setState({ listeningHistory: seed });
    }
    void useAudioVisualizerStore.getState().start();
    const view = demoViewParam();
    if (view === "ambient") setAmbientOpen(true);
    else if (view === "widget") useAppStore.getState().setMiniMode(true);
    else if (view === "library" || view === "lyrics" || view === "stats") useAppStore.getState().navigate({ type: view });
  }, [demoMode, setAmbientOpen]);

  // Connect to official Spotify Soloist local WebSocket when enabled
  useEffect(() => {
    if (demoMode || isAndroidRuntime()) return;
    if (!soloistEnabled) {
      disconnectSoloist();
      return;
    }
    connectSoloist(soloistWsUrl);
    return () => {
      disconnectSoloist();
    };
  }, [demoMode, soloistEnabled, soloistWsUrl, connectSoloist, disconnectSoloist]);

  // Dynamic OKLCH album-art color extraction
  useEffect(() => {
    let cancelled = false;
    const isDark = theme === "dark";

    const restorePreset = () => {
      const preset = ACCENT_PRESETS.find((p) => p.id === accent) ?? ACCENT_PRESETS[0];
      const root = document.documentElement;
      root.style.setProperty("--accent-hue", String(preset.hue));
      root.style.setProperty("--primary", isDark ? preset.darkPrimary : preset.lightPrimary);
      root.style.setProperty("--primary-foreground", textOnCss(isDark ? preset.darkPrimary : preset.lightPrimary));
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
        if (t.durationMs - player.progressMs <= 1500 * player.speed) {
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

  useListeningLog();
  useShareLyrics();
  useOverlayLyrics();

  const evenVolume = useAppStore((s) => s.evenVolume);
  const speed = useAppStore((s) => s.playbackSpeed);
  const equalizerOn = useAppStore((s) => s.equalizerOn);
  const equalizerGains = useAppStore((s) => s.equalizerGains);
  // Pausing at the end of a song and A–B loops need the song to play until its end
  const staysOnSong = useExtrasStore((s) => s.sleepEndOfTrack || (s.loopB !== null && s.loopTrackId === track?.id));
  const crossfade = useAppStore((s) => (staysOnSong ? 0 : s.crossfade));
  useEffect(() => {
    usePlayerStore.getState().setSound({ evenVolume, speed, equalizer: equalizerOn ? equalizerGains : null, crossfade });
  }, [evenVolume, speed, equalizerOn, equalizerGains, crossfade]);

  const discordStatus = useAppStore((s) => s.discordStatus);
  useEffect(() => {
    if (discordStatus && isMainWindow()) return startDiscordStatus();
  }, [discordStatus]);

  const closeToTray = useAppStore((s) => s.closeToTray);
  useEffect(() => {
    if (isMainWindow()) void invoke("set_close_to_tray", { enabled: closeToTray }).catch(() => {});
  }, [closeToTray]);

  // Shortcuts that work in other apps
  const shortcutsOn = useAppStore((s) => s.shortcutsOn);
  const shortcuts = useAppStore((s) => s.shortcuts);
  useEffect(() => {
    void applyShortcuts(shortcutsOn, shortcuts);
  }, [shortcutsOn, shortcuts]);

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
      if (isKeyTaken(e)) return;
      // The widget has its own keys
      if (useAppStore.getState().miniMode) return;

      if (e.key === " ") {
        e.preventDefault();
        usePlayerStore.getState().togglePlay();
      } else if (!isWebCompanion && e.key.toLowerCase() === "l") {
        const s = useAppStore.getState();
        if (s.route.type === "lyrics") s.goBack();
        else s.navigate({ type: "lyrics" });
      } else if (!isWebCompanion && e.key.toLowerCase() === "f") {
        const s = useAppStore.getState();
        s.setAmbientOpen(!s.ambientOpen);
      } else if (e.key.toLowerCase() === "m") {
        usePlayerStore.getState().toggleMute();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isWebCompanion]);

  const [availableUpdate, setAvailableUpdate] = useState<{ version: string; installing: boolean } | null>(null);

  // Looks for updates when Glint opens and every few hours after that
  useEffect(() => {
    if (!isTauriRuntime() || isAndroidRuntime()) return;
    let cancelled = false;
    let timer = 0;
    const channel = enableDevUpdates ? "dev" : "stable";
    const checkIn = (ms: number) => {
      timer = window.setTimeout(async () => {
        try {
          const version = await invoke<string | null>("check_for_update", { channel });
          if (cancelled) return;
          if (version) setAvailableUpdate({ version, installing: false });
          else checkIn(UPDATE_CHECK_MS);
        } catch {
          // Offline, or the update server is busy
          if (!cancelled) checkIn(UPDATE_RETRY_MS);
        }
      }, ms);
    };
    checkIn(3500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enableDevUpdates]);

  const installAvailableUpdate = async () => {
    setAvailableUpdate((prev) => (prev ? { ...prev, installing: true } : null));
    try {
      const channel = enableDevUpdates ? "dev" : "stable";
      const installed = await invoke<boolean>("install_update", { channel });
      if (installed) {
        await relaunch();
      }
    } catch {
      setAvailableUpdate(null);
    }
  };

  if (isWebCompanion) {
    return (
      <>
        <NowPlayingStatus />
        <AmbientNowPlaying locked />
      </>
    );
  }

  if (miniMode) {
    return <DemoWidget />;
  }

  const renderView = () => {
    switch (route.type) {
      case "obs":
        return <SettingsView initialTab="obs" />;
      case "deskthing":
        return <SettingsView initialTab="deskthing" />;
      case "lyrics":
        return <LyricsView />;
      case "library":
        return <LibraryView page={route.page ?? { kind: "songs" }} />;
      case "stats":
        return <StatsView />;
      case "settings":
        return <SettingsView initialTab={route.tab ?? "appearance"} />;
      default:
        return <HomeView />;
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-background pl-[var(--safe-left)] pr-[var(--safe-right)] text-foreground">
      <a
        href="#content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("content")?.focus();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <NowPlayingStatus />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <TopBar />
          <ScrollArea ref={scrollRef} className="flex-1">
            <main id="content" tabIndex={-1} className="min-h-full pb-8 outline-none">
              <ErrorBoundary resetKey={route}>{renderView()}</ErrorBoundary>
            </main>
          </ScrollArea>
        </div>
      </div>

      {isMainWindow() && <ShareFavoriteWithWidget />}
      <ErrorBoundary resetKey={track?.id}>
        <PlayerBar />
      </ErrorBoundary>
      <MobileNav />
      <ErrorBoundary resetKey={ambientOpen} onClose={() => setAmbientOpen(false)}>
        <AmbientNowPlaying />
      </ErrorBoundary>
      <WhatsNew />

      {demoMode && (demoSurface === "deskthing" || demoSurface === "mobile" || demoSurface === "obs") && (
        <DemoDeviceStage surface={demoSurface} />
      )}

      {demoMode && (
        <DemoSwitcher
          surface={ambientOpen ? "ambient" : demoSurface}
          onSelectSurface={(next) => {
            if (next === "ambient") {
              setDemoSurface("desktop");
              setAmbientOpen(true);
            } else {
              setAmbientOpen(false);
              setDemoSurface(next);
            }
          }}
        />
      )}

      {availableUpdate && (
        <div className="fixed right-4 bottom-24 z-40 flex items-center gap-3 rounded-2xl border border-primary/40 bg-card/95 px-4 py-2.5 text-xs shadow-2xl backdrop-blur-xl">
          <span>
            Glint <strong>v{availableUpdate.version}</strong> is available
          </span>
          <button
            type="button"
            disabled={availableUpdate.installing}
            onClick={() => void installAvailableUpdate()}
            className="rounded-full bg-primary px-3 py-1 font-semibold text-primary-foreground cursor-pointer disabled:opacity-60"
          >
            {availableUpdate.installing ? "Installing..." : "Update and restart"}
          </button>
          <button
            type="button"
            onClick={() => setAvailableUpdate(null)}
            className="text-muted-foreground hover:text-foreground cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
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
  const scale = Math.max(0.7, Math.min(2.0, Number(params.get("scale") || "1") || 1));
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

/** Viewers shouldn't see an error message on a stream, so the overlay goes away and comes back by itself. */
function ReloadSoon() {
  useEffect(() => {
    const timer = window.setTimeout(() => window.location.reload(), 5000);
    return () => window.clearTimeout(timer);
  }, []);
  return null;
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
  const startNativeWatcher = usePlayerStore((s) => s.startNativeWatcher);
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
    const stopWatcher = startNativeWatcher();
    const id = window.setInterval(() => tickProgress(), 1000);
    return () => {
      stopWatcher();
      window.clearInterval(id);
    };
  }, [startNativeWatcher, tickProgress]);

  // Dynamic OKLCH album-art color extraction in standalone DeskThing mode
  useEffect(() => {
    let cancelled = false;
    const isDark = theme === "dark";
    const restorePreset = () => {
      const preset = ACCENT_PRESETS.find((p) => p.id === accent) ?? ACCENT_PRESETS[0];
      const root = document.documentElement;
      root.style.setProperty("--accent-hue", String(preset.hue));
      root.style.setProperty("--primary", isDark ? preset.darkPrimary : preset.lightPrimary);
      root.style.setProperty("--primary-foreground", textOnCss(isDark ? preset.darkPrimary : preset.lightPrimary));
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
      if (isKeyTaken(e)) return;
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

function StandaloneMiniMode() {
  const uiStyle = useAppStore(shownUiStyle);
  const dynamicColors = useAppStore((s) => s.dynamicColors);
  const adaptiveControls = useAppStore((s) => s.adaptiveControls);
  const theme = useAppStore((s) => s.theme);
  const accent = useAppStore((s) => s.accent);
  const customTheme = useAppStore((s) => s.customTheme);
  const setActiveAccentHex = useAppStore((s) => s.setActiveAccentHex);

  const track = usePlayerStore((s) => s.track);
  const startNativeWatcher = usePlayerStore((s) => s.startNativeWatcher);
  const tickProgress = usePlayerStore((s) => s.tickProgress);
  const soloistEnabled = useAppStore((s) => s.soloistEnabled);
  const soloistWsUrl = useAppStore((s) => s.soloistWsUrl);

  useEffect(() => {
    const stopWatcher = startNativeWatcher();
    const id = window.setInterval(() => tickProgress(), 1000);
    return () => {
      stopWatcher();
      window.clearInterval(id);
    };
  }, [startNativeWatcher, tickProgress]);

  // The mini window has its own store, so it needs its own Soloist connection to share volume and playback
  useEffect(() => {
    if (!soloistEnabled) return;
    const { connectSoloist, disconnectSoloist } = usePlayerStore.getState();
    connectSoloist(soloistWsUrl);
    return () => disconnectSoloist();
  }, [soloistEnabled, soloistWsUrl]);

  useEffect(() => {
    let cancelled = false;
    const isDark = theme === "dark";
    const restorePreset = () => {
      const preset = ACCENT_PRESETS.find((p) => p.id === accent) ?? ACCENT_PRESETS[0];
      const root = document.documentElement;
      root.style.setProperty("--accent-hue", String(preset.hue));
      root.style.setProperty("--primary", isDark ? preset.darkPrimary : preset.lightPrimary);
      root.style.setProperty("--primary-foreground", textOnCss(isDark ? preset.darkPrimary : preset.lightPrimary));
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

  return (
    <MiniPlayerView
      onExit={() => void invoke("set_mini_mode", { enabled: false }).catch(() => {})}
      onOpenGlint={() => void invoke("show_main_window").catch(() => {})}
      onResize={([width, height]) => void invoke("set_widget_size", { width, height }).catch(() => {})}
    />
  );
}

function isMobileOrCarThingViewport(): boolean {
  if (isDemoMode()) return false;
  if (window.innerWidth === 800 && window.innerHeight === 480) return true;
  if (isTauriRuntime()) return false;
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  return isMobileUa || window.innerWidth <= 900;
}

export default function App() {
  const [ready, setReady] = useState(false);
  const modeParam = new URLSearchParams(window.location.search).get("mode");
  const [autoDeskThing, setAutoDeskThing] = useState(() => isMobileOrCarThingViewport());

  useEffect(() => {
    const onResize = () => setAutoDeskThing(isMobileOrCarThingViewport());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    hydrateQueryCache(queryClient).finally(() => setReady(true));
  }, []);

  if (!ready) {
    // The widget's window is see-through, so it stays empty until there's something to show
    if (isMiniWindow()) return null;
    return (
      <div className="flex h-full w-full items-center justify-center bg-background text-sm text-muted-foreground">
        Loading Glint...
      </div>
    );
  }

  // The standalone screens connect to players on this PC, so the demo shows its own versions instead
  const effectiveMode = isDemoMode()
    ? null
    : isMiniWindow()
    ? "mini"
    : modeParam ?? (autoDeskThing ? "deskthing" : null);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={300}>
        <ErrorBoundary fallback={effectiveMode === "obs" ? <ReloadSoon /> : undefined}>
          {effectiveMode === "obs" ? (
            <StandaloneObsMode />
          ) : effectiveMode === "mini" ? (
            <StandaloneMiniMode />
          ) : effectiveMode === "deskthing" ? (
            <StandaloneDeskThingMode />
          ) : (
            <MainShell />
          )}
        </ErrorBoundary>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
