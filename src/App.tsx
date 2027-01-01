import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { relaunch } from "@tauri-apps/plugin-process";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ScrollArea } from "@/components/ui/scroll-area";
import { AppBackdrop, useAppBackdrop } from "@/components/layout/AppBackdrop";
import { SearchDialog } from "@/components/layout/SearchDialog";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopBar } from "@/components/layout/TopBar";
import { MobileNav } from "@/components/layout/MobileNav";
import { PlayerBar } from "@/components/player/PlayerBar";
import { ScreenWeather } from "@/components/party/AmbientWeather";
import { AmbientNowPlaying } from "@/components/player/AmbientNowPlaying";
import { DemoWidget } from "@/components/mini/DemoWidget";
import { MiniPlayerView } from "@/components/mini/MiniPlayerView";
import { ShareFavoriteWithWidget } from "@/components/library/usePlayingFavorite";
import { ObsWidgetRenderer } from "@/components/obs/ObsWidgetRenderer";
import { DeskThingPlayer } from "@/components/deskthing/DeskThingPlayer";
import { DemoDeviceStage, DemoSwitcher, type DemoSurface } from "@/components/demo/DemoSwitcher";
import { StandaloneTvMode } from "@/components/tv/StandaloneTvMode";
import { TvScreen } from "@/components/tv/TvScreen";
import { HomeView } from "@/components/views/HomeView";
import { useAccentColor } from "@/hooks/useAccentColor";
import { useStartBackground } from "@/hooks/useStartBackground";
import { useScrollMemory } from "@/hooks/usePageMemory";
import { LibraryView } from "@/components/views/LibraryView";
import { LyricsBackdrop, LyricsView } from "@/components/views/LyricsView";
import { StatsView } from "@/components/views/StatsView";
import { ServerLibraryView } from "@/components/views/ServerLibraryView";
import { ForYouView } from "@/components/views/ForYouView";
import { JamView } from "@/components/views/JamView";
import { StudioView } from "@/components/views/StudioView";
import { EffectsHost } from "@/components/effects/EffectsHost";
import { JamHost } from "@/components/jam/JamHost";
import { Party } from "@/components/party/Party";
import { movingRainbow } from "@/lib/party/rainbowPainter";
import { useEstimatedBpm } from "@/lib/audio/beatSync";
import { SettingsView } from "@/components/views/SettingsView";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { Messages } from "@/components/shared/Messages";
import { WhatsNew } from "@/components/shared/ChangelogDialog";
import { NowPlayingStatus } from "@/components/shared/NowPlayingStatus";
import { FileDrop } from "@/components/shared/FileDrop";
import { LookPreviewBar } from "@/components/shared/LookPreviewBar";
import { ReconnectingNotice } from "@/components/shared/ReconnectingNotice";
import { OwnBackups } from "@/components/shared/OwnBackups";
import { reportDamagedFiles } from "@/lib/damagedFiles";
import { startDiscordStatus } from "@/lib/discordStatus";
import { startLights } from "@/lib/lights/lights";
import { useReducedMotion } from "@/lib/motion";
import { AndroidUpdateNotice } from "@/components/settings/AndroidUpdates";
import { applyShortcuts } from "@/components/settings/ShortcutsCard";
import { ShortcutsDialog } from "@/components/settings/ShortcutsDialog";
import { buildGlintLogoSvgString } from "@/components/shared/GlintLogo";
import { useScreenRate } from "@/hooks/useScreenRate";
import { useAndroidBack } from "@/hooks/useAndroidBack";
import { useAndroidDock } from "@/hooks/useAndroidDock";
import { useListeningLog } from "@/hooks/useListeningLog";
import { useShareLyrics } from "@/hooks/useLyrics";
import { useServeJukebox } from "@/hooks/useJukebox";
import { useOverlayLooks } from "@/hooks/useOverlayLooks";
import { useOverlayLyrics } from "@/hooks/useOverlayLyrics";
import { useSharedLibrary } from "@/hooks/useSharedLibrary";
import { resumeListening, useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import {
  attachQueryCachePersistence,
  hydrateQueryCache,
} from "@/lib/cache/queryCachePersistence";
import { buildDemoHistory } from "@/lib/demo/demoHistory";
import { sleepLeft } from "@/lib/local/sleepFade";
import { readChangeMs } from "@/lib/obs";
import { useSearchStore } from "@/store/searchStore";
import { useServerStore } from "@/store/serverStore";
import { followRequests } from "@/store/streamStore";
import { comboAction, isCovered, isKeyTaken, isTyping, keyAction, playerKeys } from "@/lib/playerKeys";
import { startDemoSound } from "@/lib/demo/demoSound";
import { canPlayLocal, getAndroidBridge, isAndroidRuntime, isCarThingSize, isDemoMode, isHandheld, isMac, isMainWindow, isMiniWindow, isTauriRuntime } from "@/lib/runtime";
import { SEEK_STEP_MS, seekBy } from "@/lib/seekBy";
import { isTvBrowser } from "@/lib/tv";
import { codeInAddress, lookPrefs, parseLook } from "@/lib/looks";
import {
  type ObsAlign,
  type ObsAnimation,
  type ObsFont,
  type ObsLayout,
  type ObsTheme,
  showsDark,
  useAppStore,
} from "@/store/appStore";
import { useExtrasStore } from "@/store/extrasStore";
import { useLibraryStore } from "@/store/libraryStore";
import { canShuffleAndRepeat, usePlayerStore } from "@/store/playerStore";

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
  const view = params.get("view") ?? params.get("mode");
  // A phone needs no picture of a phone around the player
  return view === "mobile" && window.innerWidth < 640 ? "ambient" : view;
}

// The website shows shared looks in the demo. This has to happen before anything is drawn, or the colors get mixed up.
const sharedLook = isDemoMode() ? codeInAddress(window.location.href) : null;
if (sharedLook) {
  try {
    // The controls stay, since they're part of how a look appears
    useAppStore.getState().tryPrefs({ ...lookPrefs(parseLook(sharedLook), useAppStore.getState(), "shared-look"), ambientAutoHide: false });
  } catch {
    // The website says what's wrong with it
  }
}

/** One step through the pages that were open. Going back from the Ambient player only closes it. False when there's nowhere to go. */
function stepPage(forward: boolean): boolean {
  const app = useAppStore.getState();
  if (app.miniMode || isCovered()) return false;
  if (app.ambientOpen) {
    if (forward) return false;
    app.setAmbientOpen(false);
    return true;
  }
  if (!(forward ? app.canGoForward() : app.canGoBack())) return false;
  if (forward) app.goForward();
  else app.goBack();
  return true;
}

/** Longer than the Ambient player takes to appear. */
const COVERED_MS = 700;

/** True while the Ambient player hides everything behind it. It ends together with closing, so the cover can fly back to the bar. */
function useCovered(ambientOpen: boolean): boolean {
  const [settled, setSettled] = useState(false);
  const covered = ambientOpen && settled;
  useEffect(() => {
    if (!ambientOpen) return setSettled(false);
    const timer = window.setTimeout(() => setSettled(true), COVERED_MS);
    return () => window.clearTimeout(timer);
  }, [ambientOpen]);

  // What isn't drawn can't have the focus, so it's given back afterwards
  const focused = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!covered) return;
    focused.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      const before = focused.current;
      const lost = !document.activeElement || document.activeElement === document.body;
      if (lost && before?.isConnected && before !== document.body) before.focus({ preventScroll: true });
    };
  }, [covered]);
  return covered;
}

function MainShell() {
  const demoMode = isDemoMode();
  useEffect(() => (demoMode ? startDemoSound() : undefined), [demoMode]);
  const isWebCompanion = !isTauriRuntime() && !demoMode;
  const route = useAppStore((s) => s.route);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  useScrollMemory(scrollRef, route);
  const ambientOpen = useAppStore((s) => s.ambientOpen);
  const setAmbientOpen = useAppStore((s) => s.setAmbientOpen);
  const miniMode = useAppStore((s) => s.miniMode);
  const [demoSurface, setDemoSurface] = useState<DemoSurface>(() => {
    const view = demoViewParam();
    return view === "deskthing" || view === "mobile" || view === "obs" || view === "tv" ? view : "desktop";
  });
  const leaveTv = useCallback(() => setDemoSurface("desktop"), []);
  const uiStyle = useAppStore((s) => s.uiStyle);
  const dark = useAppStore(showsDark);
  const activeAccentHex = useAppStore((s) => s.activeAccentHex);
  const soloistEnabled = useAppStore((s) => s.soloistEnabled);
  const soloistWsUrl = useAppStore((s) => s.soloistWsUrl);
  const enableDevUpdates = useAppStore((s) => s.enableDevUpdates);
  const appIcon = useAppStore((s) => s.appIcon);
  const appIconUseThemeColor = useAppStore((s) => s.appIconUseThemeColor);
  const appIconColor = useAppStore((s) => s.appIconColor);

  // Android: hide the system bars, or keep their icons readable against the theme when they're shown
  const androidFullscreen = useAppStore((s) => s.androidFullscreen);
  useEffect(() => {
    getAndroidBridge()?.setFullscreen?.(androidFullscreen, !dark);
  }, [androidFullscreen, dark]);

  useScreenRate(ambientOpen || route.type === "lyrics");
  useAndroidDock();
  useAndroidBack();

  // Keep browser favicon, desktop taskbar/tray icon, and Android launcher icon synced with chosen Glint logo & color
  const lastAndroidIconRef = useRef<string | null>(null);
  const iconHex = appIconUseThemeColor ? activeAccentHex : appIconColor;
  // Party mode changes the theme color every few seconds, too often to redraw the taskbar for
  const partyMode = useAppStore((s) => s.partyMode);
  const iconWaits = partyMode && appIconUseThemeColor;
  useEffect(() => {
    if (iconWaits) return;
    const svg = buildGlintLogoSvgString(appIcon, iconHex);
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
  }, [appIcon, iconHex, iconWaits]);

  const track = usePlayerStore((s) => s.track);
  const currentLyric = usePlayerStore((s) => s.currentLyric);
  const volumePercent = usePlayerStore((s) => s.volumePercent);
  const volumeKnown = usePlayerStore((s) => s.volumeKnown);
  const canShuffle = usePlayerStore(canShuffleAndRepeat);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeat = usePlayerStore((s) => s.repeat);
  const surprises = useAppStore((s) => s.surprises);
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
    if (isMainWindow() || isAndroidRuntime()) resumeListening();
  }, []);

  // Load the saved music library, then look for new files
  useEffect(() => {
    if (!canPlayLocal()) return;
    void useLibraryStore.getState().init();
    void useServerStore.getState().init();
    void usePlayerStore.getState().findSavedQueue();
  }, []);

  // Initialize Web Demo Mode (seed realistic stats history + start simulated audio FFT)
  useEffect(() => {
    if (!demoMode) return;
    if (useExtrasStore.getState().listeningHistory.length === 0) {
      const seed = buildDemoHistory();
      useExtrasStore.setState({ listeningHistory: seed });
    }
    void useAudioVisualizerStore.getState().start();
    const view = demoViewParam();
    if (view === "ambient") setAmbientOpen(true);
    else if (view === "widget") useAppStore.getState().setMiniMode(true);
    else if (view === "library" || view === "lyrics" || view === "stats" || view === "foryou" || view === "studio" || view === "jam") useAppStore.getState().navigate({ type: view });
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

  useAccentColor();
  useStartBackground();

  // Push live lyric line & accent hex to Rust local HTTP server (for OBS & DeskThing)
  useEffect(() => {
    // Phones don't have overlays
    if (!isTauriRuntime() || isAndroidRuntime()) return;
    invoke("sync_overlay_meta", {
      currentLyric,
      nextLyric,
      accentHex: activeAccentHex,
      uiStyle,
      rainbow: partyMode ? movingRainbow() : null,
    }).catch(() => {});
  }, [currentLyric, nextLyric, activeAccentHex, uiStyle, partyMode]);

  // On its own, so a new lyric line can't undo a volume that a phone has just changed
  useEffect(() => {
    if (!isTauriRuntime() || isAndroidRuntime() || !volumeKnown) return;
    invoke("sync_volume", { volume: volumePercent }).catch(() => {});
  }, [volumePercent, volumeKnown]);

  useEffect(() => {
    if (!isTauriRuntime() || isAndroidRuntime()) return;
    invoke("sync_play_modes", { shuffle: canShuffle ? shuffle : null, repeat: canShuffle ? repeat : null }).catch(() => {});
  }, [canShuffle, shuffle, repeat]);

  useEffect(() => {
    if (!isTauriRuntime() || isAndroidRuntime()) return;
    invoke("sync_surprises", { on: surprises }).catch(() => {});
  }, [surprises]);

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

      const song = player.isPlaying && t ? { positionMs: player.progressMs, durationMs: t.durationMs, speed: player.speed } : null;
      const sleep = sleepLeft(extras, song, Date.now());
      if (sleep && sleep.leftMs <= 0) {
        if (player.isPlaying) player.togglePlay();
        extras.cancelSleepTimer();
      } else if (sleep && player.isPlaying && sleep.leftMs <= sleep.fadeMs) {
        // Pausing or playing during the fade means someone is still awake
        player.fadeLocal(sleep.leftMs, extras.cancelSleepTimer);
      } else {
        player.endFade();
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

  // Brings the sound back right away when the timer is canceled or set again while the music fades
  const sleepTimer = useExtrasStore((s) => `${s.sleepEndsAt} ${s.sleepEndOfTrack}`);
  useEffect(() => usePlayerStore.getState().endFade(), [sleepTimer]);

  useListeningLog();
  useShareLyrics();
  useOverlayLyrics();
  useOverlayLooks();
  useServeJukebox();
  useSharedLibrary();
  useEffect(followRequests, []);

  const evenVolume = useAppStore((s) => s.evenVolume);
  const speed = useAppStore((s) => s.playbackSpeed);
  const equalizerOn = useAppStore((s) => s.equalizerOn);
  const equalizerGains = useAppStore((s) => s.equalizerGains);
  const transition = useAppStore((s) => s.transition);
  // Pausing at the end of a song and A–B loops need the song to play until its end
  const staysOnSong = useExtrasStore((s) => s.sleepEndOfTrack || (s.loopB !== null && s.loopTrackId === track?.id));
  const crossfade = useAppStore((s) => (staysOnSong ? 0 : s.crossfade));
  useEffect(() => {
    usePlayerStore.getState().setSound({ evenVolume, speed, equalizer: equalizerOn ? equalizerGains : null, crossfade, transition });
  }, [evenVolume, speed, equalizerOn, equalizerGains, crossfade, transition]);

  // Effects that follow the beat need the tempo
  const heardBpm = useEstimatedBpm((s) => s.bpm);
  useEffect(() => {
    const player = usePlayerStore.getState();
    // What was heard already has the speed in it, and the player adds that by itself
    player.setLocalBpm(player.localPlaying()?.bpm ?? (heardBpm && heardBpm / (player.speed || 1)));
  }, [track?.queueUid, heardBpm]);

  const discordStatus = useAppStore((s) => s.discordStatus);
  useEffect(() => {
    if (discordStatus && isMainWindow()) return startDiscordStatus();
  }, [discordStatus]);

  const reducedMotion = useReducedMotion();
  useEffect(() => {
    if (isMainWindow()) return startLights(reducedMotion);
  }, [reducedMotion]);

  // So the widget opens at the right size, also from the tray or a shortcut
  const miniLayout = useAppStore((s) => s.miniLayout);
  useEffect(() => {
    if (isMainWindow()) void invoke("set_widget_layout", { layout: miniLayout }).catch(() => {});
  }, [miniLayout]);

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

  // By then the files that are needed at the start have been read
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const timer = window.setTimeout(() => void reportDamagedFiles().catch(() => {}), 5000);
    return () => window.clearTimeout(timer);
  }, []);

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
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const showShortcuts = useCallback(() => setShortcutsOpen(true), []);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const combo = comboAction(playerKeys(isWebCompanion), e, isMac());
      if (combo) {
        const search = useSearchStore.getState();
        if (combo === "search") {
          // Even when nothing opens, so the browser doesn't open its own search
          e.preventDefault();
          if (search.open) search.setOpen(false);
          else if (!useAppStore.getState().miniMode && !isCovered()) search.setOpen(true);
        } else if (!isTyping(e.target)) {
          e.preventDefault();
          stepPage(combo === "pageForward");
        }
        return;
      }
      if (isKeyTaken(e)) return;
      // The widget has its own keys
      if (useAppStore.getState().miniMode) return;

      const s = useAppStore.getState();
      switch (keyAction(playerKeys(isWebCompanion), e.key)) {
        case "play":
          e.preventDefault();
          void usePlayerStore.getState().togglePlay();
          break;
        case "lyrics":
          if (s.ambientOpen) {
            // These layouts have lyrics of their own, and the others make way for the page
            if (s.widgetLayout === "stage" || s.widgetLayout === "split-karaoke") {
              s.setAmbientLyrics(!s.ambientLyrics);
              break;
            }
            s.setAmbientOpen(false);
            if (s.route.type !== "lyrics") s.navigate({ type: "lyrics" });
          } else if (s.route.type === "lyrics") s.goBack();
          else s.navigate({ type: "lyrics" });
          break;
        case "ambient":
          s.setAmbientOpen(!s.ambientOpen);
          break;
        case "back":
        case "forward":
          if (e.shiftKey) break;
          e.preventDefault();
          seekBy(e.key === "ArrowLeft" ? -SEEK_STEP_MS : SEEK_STEP_MS, e.repeat);
          break;
        case "mute":
          usePlayerStore.getState().toggleMute();
          break;
        case "help":
          if (!isAndroidRuntime() && !isCovered()) setShortcutsOpen(true);
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isWebCompanion]);

  // The mouse's back and forward buttons
  useEffect(() => {
    if (isWebCompanion) return;
    const onMouseUp = (e: MouseEvent) => {
      if ((e.button === 3 || e.button === 4) && stepPage(e.button === 4)) e.preventDefault();
    };
    window.addEventListener("mouseup", onMouseUp);
    return () => window.removeEventListener("mouseup", onMouseUp);
  }, [isWebCompanion]);

  const backdropCover = useAppBackdrop();
  const covered = useCovered(ambientOpen);
  // Keeps scrolling and running animations where they are, which removing it wouldn't
  const under = covered ? ({ contentVisibility: "hidden" } as const) : undefined;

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
        <ScreenWeather />
        <ReconnectingNotice />
        {shortcutsOpen && <ShortcutsDialog webPlayer onClose={() => setShortcutsOpen(false)} />}
      </>
    );
  }

  const demoSwitcher = demoMode && !new URLSearchParams(window.location.search).has("embed") && (
    <DemoSwitcher
      surface={miniMode ? null : ambientOpen ? "ambient" : demoSurface}
      onSelectSurface={(next) => {
        if (miniMode) useAppStore.getState().setMiniMode(false);
        setAmbientOpen(next === "ambient");
        setDemoSurface(next === "ambient" ? "desktop" : next);
      }}
    />
  );

  if (miniMode) {
    return (
      <>
        <DemoWidget />
        {demoSwitcher}
      </>
    );
  }

  const renderView = () => {
    switch (route.type) {
      case "obs":
        return <SettingsView tab="obs" />;
      case "deskthing":
        return <SettingsView tab="deskthing" />;
      case "lyrics":
        return <LyricsView />;
      case "library":
        return route.page?.kind === "server" ? <ServerLibraryView page={route.page.page} /> : <LibraryView page={route.page ?? { kind: "songs" }} />;
      case "stats":
        return <StatsView />;
      case "foryou":
        return <ForYouView />;
      case "studio":
        return <StudioView />;
      case "jam":
        return <JamView />;
      case "settings":
        return <SettingsView tab={route.tab} />;
      default:
        return <HomeView />;
    }
  };

  return (
    <div
      data-app-backdrop={backdropCover ? "" : undefined}
      className="relative flex h-full w-full flex-col overflow-hidden bg-background pl-[var(--safe-left)] pr-[var(--safe-right)] text-foreground"
    >
      <div className="pointer-events-none absolute inset-0" style={under}>
        {backdropCover && <AppBackdrop coverUrl={backdropCover} still={ambientOpen || route.type === "lyrics"} />}
        <LyricsBackdrop shown={route.type === "lyrics"} still={covered} />
      </div>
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
      <div className="flex min-h-0 flex-1 flex-col" style={under}>
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          <Sidebar />
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            <TopBar />
            <AndroidUpdateNotice />
            <ScrollArea ref={scrollRef} className="flex-1">
              <main id="content" tabIndex={-1} className="min-h-full pb-8 outline-none">
                <ErrorBoundary resetKey={route}>
                  <div key={route.type} className="view-switch-anim min-h-full">
                    {renderView()}
                  </div>
                </ErrorBoundary>
              </main>
            </ScrollArea>
          </div>
        </div>
        <ErrorBoundary resetKey={track?.id}>
          <PlayerBar />
        </ErrorBoundary>
        <MobileNav />
      </div>

      {isMainWindow() && <ShareFavoriteWithWidget />}
      <ErrorBoundary resetKey={ambientOpen} onClose={() => setAmbientOpen(false)}>
        <AmbientNowPlaying />
      </ErrorBoundary>
      <WhatsNew />
      <OwnBackups />
      <SearchDialog onShowShortcuts={showShortcuts} />
      <LookPreviewBar />
      {isMainWindow() && <FileDrop />}
      <EffectsHost />
      <JamHost />
      <Party />
      {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}

      {demoMode && (demoSurface === "deskthing" || demoSurface === "mobile" || demoSurface === "obs") && (
        <DemoDeviceStage surface={demoSurface} />
      )}

      {demoMode && demoSurface === "tv" && !ambientOpen && (
        <div className="fixed inset-0 z-50"><TvScreen onExit={leaveTv} /></div>
      )}

      {demoSwitcher}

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
  const changeMs = readChangeMs(params.get("change"));
  const showLyrics = params.get("lyrics") !== "0";
  const showEq = params.get("eq") !== "0";
  const showProgress = params.get("progress") !== "0";
  const showAlbum = params.get("album") === "1";
  const showTimestamps = params.get("time") === "1";
  const showCover = params.get("cover") !== "0";
  const flip = params.get("flip") === "1";
  const glow = params.get("glow") !== "0";
  const scale = Math.max(0.7, Math.min(2.0, Number(params.get("scale") || "1") || 1));
  const number = (key: string, min: number, max: number, usual: number) => {
    const wanted = parseFloat(params.get(key) ?? "");
    return Number.isNaN(wanted) ? usual : Math.max(min, Math.min(max, wanted));
  };
  const opacity = number("opacity", 0, 1, 0.84);
  const radius = number("radius", 0, 36, 20);
  const accentOverride = params.get("accent") || "";
  const align = (params.get("align") as ObsAlign) || "left";

  const startNativeWatcher = usePlayerStore((s) => s.startNativeWatcher);
  const tickProgress = usePlayerStore((s) => s.tickProgress);
  // Viewers shouldn't see an old song
  const connectionLost = usePlayerStore((s) => s.connectionLost);
  useEffect(() => {
    const stopWatcher = startNativeWatcher();
    const id = window.setInterval(() => tickProgress(), 1000);
    return () => {
      stopWatcher();
      window.clearInterval(id);
    };
  }, [startNativeWatcher, tickProgress]);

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
        changeMs={changeMs}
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
        forceHidden={connectionLost}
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

  useAccentColor();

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

  return (
    <>
      <ScreenWeather />
      <DeskThingPlayer className="web-player pt-[var(--safe-top)] pr-[var(--safe-right)] pb-[var(--safe-bottom)] pl-[var(--safe-left)]" />
      <ReconnectingNotice />
    </>
  );
}

function StandaloneMiniMode() {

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

  useAccentColor();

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
  if (isCarThingSize(window.innerWidth, window.innerHeight)) return true;
  if (isTauriRuntime()) return false;
  return isHandheld(navigator.userAgent, navigator.maxTouchPoints) || window.innerWidth <= 900;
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
    : modeParam ?? (!isTauriRuntime() && isTvBrowser(navigator.userAgent) ? "tv" : autoDeskThing ? "deskthing" : null);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={300}>
        <ErrorBoundary fallback={effectiveMode === "obs" ? <ReloadSoon /> : undefined}>
          {effectiveMode === "obs" ? (
            <StandaloneObsMode />
          ) : effectiveMode === "mini" ? (
            <StandaloneMiniMode />
          ) : effectiveMode === "tv" ? (
            <StandaloneTvMode />
          ) : effectiveMode === "deskthing" ? (
            <StandaloneDeskThingMode />
          ) : (
            <MainShell />
          )}
        </ErrorBoundary>
        {effectiveMode !== "obs" && <Messages />}
      </TooltipProvider>
    </QueryClientProvider>
  );
}
