import { version as appVersion } from "../../../package.json";
import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useQueryClient } from "@tanstack/react-query";
import { relaunch } from "@tauri-apps/plugin-process";
import {
  AudioWaveform,
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  Keyboard,
  Loader2,
  Moon,
  Palette,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Sun,
  Tablet,
  Terminal,
  Trash2,
  Tv,
  Type,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EqualizerBars } from "@/components/shared/EqualizerBars";
import { VisualizerColorInputs } from "@/components/shared/VisualizerColorInputs";
import { CustomVisualizerStudio } from "@/components/shared/CustomVisualizerStudio";
import { GlintLogo } from "@/components/shared/GlintLogo";
import { DeskThingView } from "@/components/views/DeskThingView";
import { ObsStudioView } from "@/components/views/ObsStudioView";
import { useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import { clearPersistedCache, getPersistedCacheCount } from "@/lib/cache/queryCachePersistence";
import {
  getAndroidAudioHud,
  getAndroidBridge,
  getShizukuStatus,
  isAndroidRuntime,
  isTauriRuntime,
  openExternalUrl,
  parseShizukuExec,
  type AndroidAudioHud,
  type ShizukuStatus,
} from "@/lib/runtime";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { MoreOptions } from "@/components/ui/more-options";
import { SettingsSearch } from "@/components/views/SettingsSearch";
import { useSystemReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import {
  ACCENT_PRESETS,
  APP_ICON_OPTIONS,
  BACKGROUND_EFFECT_OPTIONS,
  EQ_BAND_LABELS,
  EQ_PRESETS,
  UI_STYLE_OPTIONS,
  type AnimationPreset,
  type CoverShape,
  type EqPreset,
  type EqStyle,
  type GlassIntensity,
  type IdleIndicator,
  type LyricsSize,
  type SettingsTab,
  type VisualizerColorMode,
  type WidgetLayout,
  useAppStore,
} from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

interface ManagedSoloistStatus {
  installed: boolean;
  binaryPath: string;
  running: boolean;
  pid: number | null;
  expired: boolean;
  lastError: string | null;
  logs: string[];
  defaultDownloadUrl: string;
}

export function SettingsView({ initialTab = "general" }: { initialTab?: SettingsTab }) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [confirmReset, setConfirmReset] = useState(false);
  const systemReducedMotion = useSystemReducedMotion();
  const followSystemMotion = useAppStore((s) => s.followSystemMotion);
  const setFollowSystemMotion = useAppStore((s) => s.setFollowSystemMotion);
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const uiStyle = useAppStore((s) => s.uiStyle);
  const setUiStyle = useAppStore((s) => s.setUiStyle);
  const accent = useAppStore((s) => s.accent);
  const setAccent = useAppStore((s) => s.setAccent);
  const dynamicColors = useAppStore((s) => s.dynamicColors);
  const setDynamicColors = useAppStore((s) => s.setDynamicColors);
  const adaptiveControls = useAppStore((s) => s.adaptiveControls);
  const setAdaptiveControls = useAppStore((s) => s.setAdaptiveControls);
  const ambientMotion = useAppStore((s) => s.ambientMotion);
  const setAmbientMotion = useAppStore((s) => s.setAmbientMotion);
  const glassIntensity = useAppStore((s) => s.glassIntensity);
  const setGlassIntensity = useAppStore((s) => s.setGlassIntensity);
  const coverShape = useAppStore((s) => s.coverShape);
  const setCoverShape = useAppStore((s) => s.setCoverShape);
  const widgetLayout = useAppStore((s) => s.widgetLayout);
  const setWidgetLayout = useAppStore((s) => s.setWidgetLayout);
  const backgroundEffect = useAppStore((s) => s.backgroundEffect);
  const setBackgroundEffect = useAppStore((s) => s.setBackgroundEffect);
  const visualizerOptions = useAppStore((s) => s.visualizerOptions);
  const setVisualizerOptions = useAppStore((s) => s.setVisualizerOptions);
  const resetVisualizerOptions = useAppStore((s) => s.resetVisualizerOptions);
  const pillSingleLyric = useAppStore((s) => s.pillSingleLyric);
  const setPillSingleLyric = useAppStore((s) => s.setPillSingleLyric);
  const animateWidgetLyrics = useAppStore((s) => s.animateWidgetLyrics);
  const setAnimateWidgetLyrics = useAppStore((s) => s.setAnimateWidgetLyrics);
  const idleIndicator = useAppStore((s) => s.idleIndicator);
  const setIdleIndicator = useAppStore((s) => s.setIdleIndicator);
  const showDeskThingControls = useAppStore((s) => s.showDeskThingControls);
  const setShowDeskThingControls = useAppStore((s) => s.setShowDeskThingControls);
  const animationPreset = useAppStore((s) => s.animationPreset);
  const setAnimationPreset = useAppStore((s) => s.setAnimationPreset);
  const lyricsSize = useAppStore((s) => s.lyricsSize);
  const setLyricsSize = useAppStore((s) => s.setLyricsSize);
  const showKaraokeInterludes = useAppStore((s) => s.showKaraokeInterludes);
  const setShowKaraokeInterludes = useAppStore((s) => s.setShowKaraokeInterludes);
  const soloistEnabled = useAppStore((s) => s.soloistEnabled);
  const setSoloistEnabled = useAppStore((s) => s.setSoloistEnabled);
  const soloistWsUrl = useAppStore((s) => s.soloistWsUrl);
  const setSoloistWsUrl = useAppStore((s) => s.setSoloistWsUrl);
  const soloistApiKey = useAppStore((s) => s.soloistApiKey);
  const setSoloistApiKey = useAppStore((s) => s.setSoloistApiKey);
  const soloistRememberKey = useAppStore((s) => s.soloistRememberKey);
  const setSoloistRememberKey = useAppStore((s) => s.setSoloistRememberKey);
  const soloistAutoStart = useAppStore((s) => s.soloistAutoStart);
  const setSoloistAutoStart = useAppStore((s) => s.setSoloistAutoStart);
  const soloistDeviceName = useAppStore((s) => s.soloistDeviceName);
  const setSoloistDeviceName = useAppStore((s) => s.setSoloistDeviceName);
  const enableDevUpdates = useAppStore((s) => s.enableDevUpdates);
  const setEnableDevUpdates = useAppStore((s) => s.setEnableDevUpdates);
  const appIcon = useAppStore((s) => s.appIcon);
  const setAppIcon = useAppStore((s) => s.setAppIcon);
  const appIconUseThemeColor = useAppStore((s) => s.appIconUseThemeColor);
  const setAppIconUseThemeColor = useAppStore((s) => s.setAppIconUseThemeColor);
  const appIconColor = useAppStore((s) => s.appIconColor);
  const setAppIconColor = useAppStore((s) => s.setAppIconColor);
  const androidFullscreen = useAppStore((s) => s.androidFullscreen);
  const setAndroidFullscreen = useAppStore((s) => s.setAndroidFullscreen);
  const shizukuDockMode = useAppStore((s) => s.shizukuDockMode);
  const setShizukuDockMode = useAppStore((s) => s.setShizukuDockMode);
  const shizukuDockDnd = useAppStore((s) => s.shizukuDockDnd);
  const setShizukuDockDnd = useAppStore((s) => s.setShizukuDockDnd);
  const activeAccentHex = useAppStore((s) => s.activeAccentHex);
  const customTheme = useAppStore((s) => s.customTheme);
  const setCustomTheme = useAppStore((s) => s.setCustomTheme);
  const resetCustomTheme = useAppStore((s) => s.resetCustomTheme);
  const eqStyle = useAppStore((s) => s.eqStyle);
  const setEqStyle = useAppStore((s) => s.setEqStyle);
  const eqPreset = useAppStore((s) => s.eqPreset);
  const setEqPreset = useAppStore((s) => s.setEqPreset);
  const eqBands = useAppStore((s) => s.eqBands);
  const setEqBand = useAppStore((s) => s.setEqBand);
  const eqBarCount = useAppStore((s) => s.eqBarCount);
  const setEqBarCount = useAppStore((s) => s.setEqBarCount);
  const eqMirrored = useAppStore((s) => s.eqMirrored);
  const setEqMirrored = useAppStore((s) => s.setEqMirrored);
  const eqPeakCaps = useAppStore((s) => s.eqPeakCaps);
  const setEqPeakCaps = useAppStore((s) => s.setEqPeakCaps);
  const resetCustomizations = useAppStore((s) => s.resetCustomizations);

  const sourceLabel = usePlayerStore((s) => s.sourceLabel);
  const isNativeBridge = usePlayerStore((s) => s.isNativeBridge);
  const serverPort = usePlayerStore((s) => s.serverPort);
  const soloistStatus = usePlayerStore((s) => s.soloistStatus);
  const soloistError = usePlayerStore((s) => s.soloistError);
  const connectSoloist = usePlayerStore((s) => s.connectSoloist);

  const visualizerActive = useAudioVisualizerStore((s) => s.active);
  const visualizerError = useAudioVisualizerStore((s) => s.error);
  const visualizerSensitivity = useAudioVisualizerStore((s) => s.sensitivity);
  const startVisualizer = useAudioVisualizerStore((s) => s.start);
  const stopVisualizer = useAudioVisualizerStore((s) => s.stop);
  const setVisualizerSensitivity = useAudioVisualizerStore((s) => s.setSensitivity);

  const queryClient = useQueryClient();
  const [cachedCount, setCachedCount] = useState(0);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [wsInput, setWsInput] = useState(soloistWsUrl);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const [managed, setManaged] = useState<ManagedSoloistStatus | null>(null);
  const [downloadingSoloist, setDownloadingSoloist] = useState(false);
  const [startingSoloist, setStartingSoloist] = useState(false);
  const [soloistManagerError, setSoloistManagerError] = useState<string | null>(null);
  const [showSoloistLogs, setShowSoloistLogs] = useState(false);
  const [customDownloadUrl, setCustomDownloadUrl] = useState("");

  const soloistWsHost = (wsInput.trim() || "ws://127.0.0.1:9090").replace(/^wss?:\/\//, "");
  const soloistBinDisplay = managed?.binaryPath
    ? managed.binaryPath.includes(" ")
      ? `"${managed.binaryPath}"`
      : managed.binaryPath
    : "soloist";
  const soloistLaunchCmd = `${soloistBinDisplay} --device-name "${soloistDeviceName || "Glint"}" --api-key "$SOLOIST_API_KEY" --ws ${soloistWsHost}`;

  useEffect(() => {
    setWsInput(soloistWsUrl);
  }, [soloistWsUrl]);

  const handleSaveSoloistUrl = () => {
    const trimmed = wsInput.trim() || "ws://127.0.0.1:9090";
    setSoloistWsUrl(trimmed);
    if (soloistEnabled) {
      connectSoloist(trimmed);
    }
  };

  const handleCopySoloistCmd = async () => {
    try {
      await navigator.clipboard.writeText(soloistLaunchCmd);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const [shizukuStatus, setShizukuStatus] = useState<ShizukuStatus | null>(null);
  const [audioHud, setAudioHud] = useState<AndroidAudioHud | null>(null);
  const [shizukuMsg, setShizukuMsg] = useState<string | null>(null);
  const isAndroid = isAndroidRuntime();

  const refreshShizuku = useCallback(() => {
    if (!isAndroid) return;
    setShizukuStatus(getShizukuStatus());
    setAudioHud(getAndroidAudioHud());
  }, [isAndroid]);

  useEffect(() => {
    if (!isAndroid) return;
    refreshShizuku();
    const id = window.setInterval(refreshShizuku, 4000);
    return () => window.clearInterval(id);
  }, [isAndroid, refreshShizuku]);

  useEffect(() => {
    getPersistedCacheCount().then(setCachedCount);
  }, []);

  const handleClearCache = async () => {
    await clearPersistedCache();
    queryClient.clear();
    setCachedCount(0);
  };

  const handleCheckForUpdates = async () => {
    if (!isTauriRuntime()) {
      setUpdateStatus("Automatic updates run inside the native Tauri desktop app.");
      return;
    }
    const channel = enableDevUpdates ? "dev" : "stable";
    setCheckingUpdate(true);
    setUpdateStatus(`Checking ${channel === "dev" ? "dev prerelease" : "stable"} channel...`);
    try {
      const version = await invoke<string | null>("check_for_update", { channel });
      if (!version) {
        setUpdateStatus(`You are up to date on the ${channel} channel (v${appVersion}).`);
      } else {
        setUpdateStatus(`Downloading v${version} (${channel})...`);
        const installed = await invoke<boolean>("install_update", { channel });
        if (installed) {
          setUpdateStatus(`Installed v${version}. Restarting...`);
          await relaunch();
        }
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === "string"
          ? err
          : "No published update manifest available yet.";
      setUpdateStatus(`Update check failed: ${msg}`);
    } finally {
      setCheckingUpdate(false);
    }
  };

  const refreshManagedSoloist = useCallback(async () => {
    if (!isTauriRuntime() || isAndroidRuntime()) return;
    try {
      const status = await invoke<ManagedSoloistStatus>("get_soloist_status");
      setManaged(status);
    } catch {
      // non-desktop runtime
    }
  }, []);

  useEffect(() => {
    if (!isTauriRuntime() || isAndroidRuntime()) return;
    void refreshManagedSoloist();
    const id = window.setInterval(() => void refreshManagedSoloist(), 2500);
    return () => window.clearInterval(id);
  }, [refreshManagedSoloist]);

  const handleDownloadSoloist = async () => {
    setDownloadingSoloist(true);
    setSoloistManagerError(null);
    try {
      const status = await invoke<ManagedSoloistStatus>("download_soloist", {
        customUrl: customDownloadUrl.trim() || null,
      });
      setManaged(status);
    } catch (err) {
      setSoloistManagerError(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingSoloist(false);
    }
  };

  const handleStartSoloist = async () => {
    setStartingSoloist(true);
    setSoloistManagerError(null);
    try {
      const cleanedWs = wsInput.trim() || "ws://127.0.0.1:9090";
      setSoloistWsUrl(cleanedWs);
      const status = await invoke<ManagedSoloistStatus>("start_soloist", {
        apiKey: soloistApiKey,
        deviceName: soloistDeviceName || "Glint",
        wsAddr: cleanedWs,
      });
      setManaged(status);
      setSoloistEnabled(true);
      window.setTimeout(() => connectSoloist(cleanedWs), 600);
    } catch (err) {
      setSoloistManagerError(err instanceof Error ? err.message : String(err));
    } finally {
      setStartingSoloist(false);
    }
  };

  const handleStopSoloist = async () => {
    setSoloistManagerError(null);
    try {
      const status = await invoke<ManagedSoloistStatus>("stop_soloist");
      setManaged(status);
    } catch (err) {
      setSoloistManagerError(err instanceof Error ? err.message : String(err));
    }
  };

  const accentDisabled =
    customTheme.enabled ||
    (uiStyle === "material" && dynamicColors) ||
    (uiStyle !== "material" && adaptiveControls);
  const reasonLabel = customTheme.enabled
    ? "Custom Theme Studio is enabled"
    : uiStyle === "material"
    ? "Dynamic Album Colors are enabled"
    : "Adaptive Player Controls are enabled";

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {isAndroid ? "Settings" : "Settings & Setup"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {isAndroid
              ? "Customize themes, audio visualizers, lyrics, and Shizuku."
              : "Customize themes, audio visualizers, Spotify Soloist, OBS overlays, and DeskThing."}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setConfirmReset(true)}>
          <RotateCcw className="h-3.5 w-3.5" />
          Reset all
        </Button>
      </div>

      <SettingsSearch onOpenTab={setActiveTab} />

      <Tabs
        value={isAndroid ? "general" : activeTab}
        onValueChange={(v) => setActiveTab(v as SettingsTab)}
        className="space-y-5"
      >
        {!isAndroid && (
          <TabsList className="grid w-full grid-cols-4">
            <TabsTrigger value="general" className="gap-1.5 text-xs sm:text-sm">
              <Palette className="h-3.5 w-3.5" />
              General
            </TabsTrigger>
            <TabsTrigger value="soloist" className="gap-1.5 text-xs sm:text-sm">
              <Zap className="h-3.5 w-3.5" />
              Soloist
            </TabsTrigger>
            <TabsTrigger value="obs" className="gap-1.5 text-xs sm:text-sm">
              <Tv className="h-3.5 w-3.5" />
              OBS Widget
            </TabsTrigger>
            <TabsTrigger value="deskthing" className="gap-1.5 text-xs sm:text-sm">
              <Tablet className="h-3.5 w-3.5" />
              DeskThing
            </TabsTrigger>
          </TabsList>
        )}

        <TabsContent value="soloist" className="space-y-6">
          {/* Unified Spotify Soloist Manager (Download, Start, Stop, WebSocket) */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Zap className="h-4 w-4 text-primary" />
                  Spotify Soloist Manager
                </CardTitle>
                <div className="flex items-center gap-1.5">
                  {managed && (
                    <Badge variant={managed.running ? "default" : "secondary"}>
                      {managed.running
                        ? `Running (PID ${managed.pid})`
                        : managed.installed
                        ? "Installed"
                        : "Not Installed"}
                    </Badge>
                  )}
                  <Badge
                    variant={
                      soloistStatus === "connected"
                        ? "default"
                        : soloistStatus === "error"
                        ? "destructive"
                        : "outline"
                    }
                    className="capitalize"
                  >
                    WS: {soloistStatus}
                  </Badge>
                </div>
              </div>
              <CardDescription>
                Download, start, and stop Spotify&apos;s official headless Soloist client directly
                from Glint with zero Web API rate limits, enabling live queue, volume, shuffle,
                repeat, and instant seek.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {isTauriRuntime() && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-muted-foreground">
                          Soloist API Key
                        </p>
                        <button
                          type="button"
                          onClick={() => openExternalUrl("https://developer.spotify.com/dashboard")}
                          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer"
                        >
                          Get API key
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      </div>
                      <Input
                        type="password"
                        value={soloistApiKey}
                        onChange={(e) => setSoloistApiKey(e.target.value)}
                        placeholder="spak_..."
                        className="font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground">Device Name</p>
                      <Input
                        value={soloistDeviceName}
                        onChange={(e) => setSoloistDeviceName(e.target.value)}
                        placeholder="Glint"
                        className="text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-border/60 bg-background/30 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium">Remember API Key</p>
                        <p className="text-xs text-muted-foreground">
                          Store key locally for auto-starts &amp; reconnects.
                        </p>
                      </div>
                      <Switch aria-label="Remember API Key"
                        checked={soloistRememberKey}
                        onCheckedChange={setSoloistRememberKey}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium">Auto-Start Soloist</p>
                        <p className="text-xs text-muted-foreground">
                          Launch Soloist automatically when Glint opens.
                        </p>
                      </div>
                      <Switch aria-label="Auto-Start Soloist"
                        checked={soloistAutoStart}
                        disabled={!managed?.installed || !soloistApiKey.trim()}
                        onCheckedChange={setSoloistAutoStart}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant={managed?.installed ? "outline" : "default"}
                      disabled={downloadingSoloist}
                      onClick={() => void handleDownloadSoloist()}
                    >
                      {downloadingSoloist ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      {downloadingSoloist
                        ? "Downloading from Spotify CDN..."
                        : managed?.expired
                        ? "Re-Download Latest Soloist"
                        : managed?.installed
                        ? "Update Soloist Binary"
                        : "Download Soloist"}
                    </Button>

                    {managed?.running ? (
                      <Button size="sm" variant="destructive" onClick={() => void handleStopSoloist()}>
                        <Square className="h-3.5 w-3.5" />
                        Stop Soloist
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        disabled={startingSoloist || !managed?.installed}
                        onClick={() => void handleStartSoloist()}
                      >
                        {startingSoloist ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                        {startingSoloist ? "Starting..." : "Start Soloist"}
                      </Button>
                    )}

                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setShowSoloistLogs((v) => !v)}
                    >
                      <Terminal className="h-3.5 w-3.5" />
                      {showSoloistLogs ? "Hide Logs" : "Show Logs"}
                    </Button>
                  </div>

                  <div className="rounded-xl border border-border/60 bg-muted/30 px-3 py-2 text-xs text-muted-foreground space-y-0.5">
                    <p>
                      {downloadingSoloist
                        ? "Downloading official Soloist binary from Spotify's servers (soloist-builds.spotifycdn.com)..."
                        : "Official Soloist builds are downloaded directly from Spotify's servers (soloist-builds.spotifycdn.com)."}
                    </p>
                    {managed?.binaryPath && (
                      <p className="font-mono text-xs text-foreground/75 break-all">
                        Path: {managed.binaryPath}
                      </p>
                    )}
                  </div>

                  {showSoloistLogs && (
                    <div className="space-y-2">
                      <Input
                        value={customDownloadUrl}
                        onChange={(e) => setCustomDownloadUrl(e.target.value)}
                        placeholder={managed?.defaultDownloadUrl || "Optional custom Soloist download URL"}
                        className="h-8 font-mono text-xs"
                      />
                      <div className="max-h-44 overflow-y-auto rounded-xl border bg-zinc-950/90 p-3 font-mono text-xs text-zinc-300 space-y-0.5">
                        {managed?.logs && managed.logs.length > 0 ? (
                          managed.logs.map((line, i) => <div key={i}>{line}</div>)
                        ) : (
                          <div className="text-zinc-500">No Soloist logs yet.</div>
                        )}
                      </div>
                    </div>
                  )}

                  {(soloistManagerError || managed?.lastError) && (
                    <p className="text-xs text-amber-500">
                      {soloistManagerError || managed?.lastError}
                    </p>
                  )}

                  <Separator />
                </>
              )}

              <div className="flex items-center justify-between gap-4">
                <div>
                  <p id="setting-auto-connect-to-soloist" className="text-sm font-medium">Auto-Connect to Soloist</p>
                  <p className="text-xs text-muted-foreground">
                    Falls back automatically to Windows SMTC / Linux MPRIS when Soloist is offline.
                  </p>
                </div>
                <Switch aria-label="Auto-Connect to Soloist" checked={soloistEnabled} onCheckedChange={setSoloistEnabled} />
              </div>

              <Separator />

              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">WebSocket Endpoint</p>
                <div className="flex items-center gap-2">
                  <Input
                    value={wsInput}
                    onChange={(e) => setWsInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSaveSoloistUrl();
                    }}
                    placeholder="ws://127.0.0.1:9090"
                    className="font-mono text-xs"
                  />
                  <Button variant="outline" size="sm" onClick={handleSaveSoloistUrl} disabled={!soloistEnabled}>
                    <RefreshCw className="h-3.5 w-3.5" />
                    Reconnect
                  </Button>
                </div>
                {soloistError && <p className="text-xs text-amber-500">{soloistError}</p>}
              </div>

              <div className="space-y-1.5 rounded-xl border border-border/70 bg-muted/40 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <Terminal className="h-3.5 w-3.5" />
                    Manual CLI command
                  </span>
                  <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={handleCopySoloistCmd}>
                    {copiedCmd ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                    {copiedCmd ? "Copied" : "Copy"}
                  </Button>
                </div>
                <pre className="whitespace-pre-wrap break-all leading-relaxed text-xs font-mono text-foreground/90">{soloistLaunchCmd}</pre>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="obs">
          <ObsStudioView embedded />
        </TabsContent>

        <TabsContent value="deskthing">
          <DeskThingView embedded />
        </TabsContent>

        <TabsContent value="general" className="space-y-6">
      {/* Theme & Accent */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Palette className="h-4 w-4 text-primary" />
            Theme &amp; Accent Color
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {isAndroid && (
            <>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p id="setting-full-screen" className="text-sm font-medium">Full Screen</p>
                  <p className="text-xs text-muted-foreground">
                    Hide the status and navigation bars. Swipe from the top or bottom edge to show them.
                  </p>
                </div>
                <Switch
                  aria-label="Full Screen"
                  checked={androidFullscreen}
                  onCheckedChange={setAndroidFullscreen}
                />
              </div>

              <Separator />
            </>
          )}

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              {theme === "dark" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
              <div>
                <p id="setting-dark-mode" className="text-sm font-medium">Dark Mode</p>
                <p className="text-xs text-muted-foreground">Switch between dark and light themes.</p>
              </div>
            </div>
            <Switch aria-label="Dark Mode" checked={theme === "dark"} onCheckedChange={(c) => setTheme(c ? "dark" : "light")} />
          </div>

          <Separator />

          <div className="space-y-2.5">
          <p id="setting-design-theme" className="text-sm font-medium">Design theme</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {UI_STYLE_OPTIONS.map((s) => {
              const selected = uiStyle === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setUiStyle(s.id)}
                  className={cn(
                    "flex items-start justify-between gap-2.5 rounded-2xl border p-3 text-left cursor-pointer transition-colors",
                    selected ? "border-primary bg-primary/10 ring-1 ring-primary/40" : "border-border/70 hover:bg-accent/60"
                  )}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{s.label}</p>
                    <p className="text-xs text-muted-foreground leading-snug mt-0.5">{s.desc}</p>
                  </div>
                  <span className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border", selected ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40")}>
                    {selected && <Check className="h-3 w-3" />}
                  </span>
                </button>
              );
            })}
          </div>
          </div>

          <Separator />

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p id="setting-accent-color" className="text-sm font-medium">Accent color</p>
              {accentDisabled && <Badge variant="secondary" className="text-xs">Auto (Album Art)</Badge>}
            </div>
            {accentDisabled && (
              <p className="rounded-lg border border-border/60 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                Disabled because <strong>{reasonLabel}</strong>. Turn it off below to pick a fixed accent color.
              </p>
            )}
            <div className={cn("grid grid-cols-3 sm:grid-cols-6 gap-2 transition-opacity", accentDisabled && "opacity-45")}>
              {ACCENT_PRESETS.map((preset) => {
                const selected = accent === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={accentDisabled}
                    onClick={() => setAccent(preset.id)}
                    className={cn(
                      "flex flex-col items-center gap-1.5 rounded-xl border p-2.5",
                      accentDisabled ? "cursor-not-allowed border-border/50" : selected ? "cursor-pointer border-primary bg-primary/10" : "cursor-pointer border-border/70 hover:bg-accent/60"
                    )}
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-full shadow-sm" style={{ backgroundColor: preset.swatch }}>
                      {selected && !accentDisabled && <Check className="h-3.5 w-3.5 text-white" />}
                    </span>
                    <span className="text-xs font-medium">{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <Separator />

          <MoreOptions label="Custom theme and app icon">
          {/* Custom Theme Overrides */}
          <div className="space-y-3 rounded-2xl border border-border/70 bg-muted/20 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p id="setting-custom-theme-studio" className="text-sm font-semibold">Custom Theme Studio</p>
                <p className="text-xs text-muted-foreground">
                  Override accent color, surface tint, corner radius, opacity, and border thickness on top of any base theme.
                </p>
              </div>
              <Switch aria-label="Custom Theme Studio"
                checked={customTheme.enabled}
                onCheckedChange={(v) => setCustomTheme({ enabled: v })}
              />
            </div>

            {customTheme.enabled && (
              <div className="space-y-3 pt-2 border-t border-border/60">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-background/50 px-3 py-2">
                    <div>
                      <p className="text-xs font-medium">Custom Accent</p>
                      <p className="font-mono text-xs text-muted-foreground">{customTheme.accentHex}</p>
                    </div>
                    <input
                      type="color"
                      value={customTheme.accentHex}
                      onChange={(e) => setCustomTheme({ accentHex: e.target.value })}
                      className="h-8 w-10 cursor-pointer rounded border border-border bg-transparent p-0.5"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-background/50 px-3 py-2">
                    <div>
                      <p className="text-xs font-medium">Panel Surface Tint</p>
                      <p className="font-mono text-xs text-muted-foreground">
                        {customTheme.surfaceHex || "Theme default"}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {customTheme.surfaceHex && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          onClick={() => setCustomTheme({ surfaceHex: "" })}
                        >
                          Clear
                        </Button>
                      )}
                      <input
                        type="color"
                        value={customTheme.surfaceHex || "#18181f"}
                        onChange={(e) => setCustomTheme({ surfaceHex: e.target.value })}
                        className="h-8 w-10 cursor-pointer rounded border border-border bg-transparent p-0.5"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">Corner Radius</span>
                      <span className="font-mono">{customTheme.radiusPx}px</span>
                    </div>
                    <Slider aria-label="Corner Radius"
                      value={[customTheme.radiusPx]}
                      min={0}
                      max={32}
                      step={2}
                      onValueChange={([v]) => setCustomTheme({ radiusPx: v })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">Panel Opacity</span>
                      <span className="font-mono">{Math.round(customTheme.panelOpacity * 100)}%</span>
                    </div>
                    <Slider aria-label="Panel Opacity"
                      value={[Math.round(customTheme.panelOpacity * 100)]}
                      min={35}
                      max={100}
                      step={5}
                      onValueChange={([v]) => setCustomTheme({ panelOpacity: v / 100 })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">Border Width</span>
                      <span className="font-mono">{customTheme.borderWidthPx}px</span>
                    </div>
                    <Slider aria-label="Border Width"
                      value={[customTheme.borderWidthPx]}
                      min={0}
                      max={3}
                      step={0.5}
                      onValueChange={([v]) => setCustomTheme({ borderWidthPx: v })}
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button variant="outline" size="sm" className="h-7 text-xs" onClick={resetCustomTheme}>
                    Reset Custom Theme
                  </Button>
                </div>
              </div>
            )}
          </div>

          <Separator />

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p id="setting-app-icon" className="text-sm font-medium">App Icon</p>
                <p className="text-xs text-muted-foreground">
                  Choose your Glint logo style and customize its accent color.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-muted-foreground">Match Theme</span>
                <Switch aria-label="Match Theme"
                  checked={appIconUseThemeColor}
                  onCheckedChange={setAppIconUseThemeColor}
                />
                {!appIconUseThemeColor && (
                  <input
                    type="color"
                    aria-label="Custom app icon color"
                    value={appIconColor}
                    onChange={(e) => setAppIconColor(e.target.value)}
                    className="h-6 w-7 cursor-pointer rounded border border-border bg-transparent p-0"
                  />
                )}
              </div>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {APP_ICON_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAppIcon(opt.id)}
                  className={cn(
                    "flex flex-col items-center gap-1.5 rounded-xl border p-2.5 cursor-pointer transition-colors",
                    appIcon === opt.id
                      ? "border-primary bg-primary/12 text-foreground"
                      : "border-border/70 text-muted-foreground hover:bg-accent/60"
                  )}
                >
                  <GlintLogo
                    icon={opt.id}
                    color={appIconUseThemeColor ? activeAccentHex : appIconColor}
                    size={42}
                    className="rounded-xl shadow-sm"
                  />
                  <span className="text-xs font-medium truncate w-full text-center">
                    {opt.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
          </MoreOptions>
        </CardContent>
      </Card>

      {/* Visuals & Atmosphere */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="h-4 w-4 text-primary" />
            Visuals &amp; Atmosphere
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p id="setting-dynamic-album-colors" className="text-sm font-medium">Dynamic Album Colors</p>
              <p className="text-xs text-muted-foreground">
                {uiStyle === "material"
                  ? "Tint Material surfaces, player controls, and backdrops from cover art."
                  : "Tint the Home & Ambient backdrop from cover art."}
              </p>
            </div>
            <Switch aria-label="Dynamic Album Colors" checked={dynamicColors} onCheckedChange={setDynamicColors} />
          </div>

          {uiStyle === "glass" && (
            <>
              <Separator />
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p id="setting-adaptive-player-controls" className="text-sm font-medium">Adaptive Player Controls</p>
                  <p className="text-xs text-muted-foreground">Match buttons and sliders to the album color.</p>
                </div>
                <Switch aria-label="Adaptive Player Controls" checked={adaptiveControls} onCheckedChange={setAdaptiveControls} />
              </div>
            </>
          )}

          <Separator />

          <div className="flex items-center justify-between gap-4">
            <div>
              <p id="setting-ambient-background-motion" className="text-sm font-medium">Ambient Background Motion</p>
              <p className="text-xs text-muted-foreground">Animate swirling gradients and lyric pulses.</p>
            </div>
            <Switch aria-label="Ambient Background Motion" checked={ambientMotion} onCheckedChange={setAmbientMotion} />
          </div>

          <Separator />

          <div className="flex items-center justify-between gap-4">
            <div>
              <p id="setting-follow-the-systems-motion-setting" className="text-sm font-medium">Follow the System&apos;s Motion Setting</p>
              <p className="text-xs text-muted-foreground">
                {systemReducedMotion
                  ? "Your system asks for less motion, so visualizers and animations are held back. Turn this off to keep them."
                  : "If your system is set to reduce motion, Glint turns off visualizers and animations too."}
              </p>
            </div>
            <Switch aria-label="Follow the System's Motion Setting" checked={followSystemMotion} onCheckedChange={setFollowSystemMotion} />
          </div>

          {uiStyle === "glass" && (
            <>
              <Separator />
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p id="setting-glass-panel-intensity" className="text-sm font-medium">Glass Panel Intensity</p>
                  <p className="text-xs text-muted-foreground">Blur depth on frosted glass panels.</p>
                </div>
                <div className="inline-flex rounded-lg bg-muted p-1">
                  {(["subtle", "rich"] as GlassIntensity[]).map((v) => (
                    <button key={v} type="button" onClick={() => setGlassIntensity(v)} className={cn("rounded-md px-3 py-1 text-xs font-medium capitalize cursor-pointer", glassIntensity === v ? "bg-background text-foreground shadow-xs" : "text-muted-foreground")}>
                      {v === "rich" ? "Rich Frosted" : "Subtle"}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          <Separator />

          <div className="space-y-2.5">
            <div>
              <p id="setting-album-cover-shape" className="text-sm font-medium">Album Cover Shape</p>
              <p className="text-xs text-muted-foreground">
                {isAndroid
                  ? "Applied across Player Bar, Ambient Player, and Widgets."
                  : "Applied across Player Bar, Ambient, DeskThing, and Widgets."}
              </p>
            </div>
            <div className="grid grid-cols-5 gap-2">
              {(
                [
                  { id: "rounded", label: "Rounded" },
                  { id: "square", label: "Square" },
                  { id: "squircle", label: "Squircle" },
                  { id: "circle", label: "Circle" },
                  { id: "vinyl", label: "Vinyl" },
                ] as { id: CoverShape; label: string }[]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setCoverShape(item.id)}
                  className={cn(
                    "rounded-xl border px-2 py-2 text-xs font-medium cursor-pointer transition-colors",
                    coverShape === item.id
                      ? "border-primary bg-primary/12 text-foreground"
                      : "border-border/70 text-muted-foreground hover:bg-accent/60"
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <Separator />

          <div className="space-y-2.5">
            <div>
              <p id="setting-player-widget-style" className="text-sm font-medium">Player Widget Style</p>
              <p className="text-xs text-muted-foreground">
                {isAndroid
                  ? "Choose the layout for Ambient Player and portrait widgets."
                  : "Choose the layout for DeskThing & compact widget views."}
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {(
                [
                  { id: "classic-deck", label: "Classic Deck" },
                  { id: "split-karaoke", label: "Split Karaoke" },
                  { id: "pill-player", label: "Pill Player" },
                  { id: "big-art", label: "Big Art" },
                  { id: "vinyl-card", label: "Vinyl Card" },
                ] as { id: WidgetLayout; label: string }[]
              ).map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setWidgetLayout(w.id)}
                  className={cn(
                    "rounded-xl border px-2.5 py-2 text-xs font-medium cursor-pointer transition-colors",
                    widgetLayout === w.id
                      ? "border-primary bg-primary/12 text-foreground"
                      : "border-border/70 text-muted-foreground hover:bg-accent/60"
                  )}
                >
                  {w.label}
                </button>
              ))}
            </div>
          </div>

          <Separator />

          <div className="flex items-center justify-between gap-3">
            <div>
              <p id="setting-animation-feel" className="text-sm font-medium">Animation Feel</p>
              <p className="text-xs text-muted-foreground">Springy Expressive, Smooth, or Minimal motion.</p>
            </div>
            <div className="inline-flex rounded-lg bg-muted p-1">
              {(["expressive", "smooth", "minimal"] as AnimationPreset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setAnimationPreset(p)}
                  className={cn(
                    "rounded-md px-3 py-1 text-xs font-medium capitalize cursor-pointer",
                    animationPreset === p ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"
                  )}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <Separator />

          <MoreOptions label="Widget and lyric details">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p id="setting-single-lyric-line-in-pill-player" className="text-sm font-medium">Single Lyric Line in Pill Player</p>
              <p className="text-xs text-muted-foreground">Show a live lyric strip inside Pill Player, Big Art, and Vinyl Card.</p>
            </div>
            <Switch aria-label="Single Lyric Line in Pill Player" checked={pillSingleLyric} onCheckedChange={setPillSingleLyric} />
          </div>

          <Separator />

          <div className="flex items-center justify-between gap-4">
            <div>
              <p id="setting-animate-lyrics-in-widget-views" className="text-sm font-medium">Animate Lyrics in Widget Views</p>
              <p className="text-xs text-muted-foreground">
                {isAndroid
                  ? "Word-by-word karaoke sweep inside Pill Player, Big Art, and Vinyl Card."
                  : "Word-by-word karaoke sweep inside Pill Player, Big Art, Vinyl Card, and OBS widgets."}
              </p>
            </div>
            <Switch aria-label="Animate Lyrics in Widget Views" checked={animateWidgetLyrics} onCheckedChange={setAnimateWidgetLyrics} />
          </div>

          <Separator />

          <div className="flex items-center justify-between gap-3">
            <div>
              <p id="setting-lyric-gap-indicator" className="text-sm font-medium">Lyric Gap Indicator</p>
              <p className="text-xs text-muted-foreground">Show pulsing dots (•••) or EQ bars during instrumental gaps in a song.</p>
            </div>
            <div className="inline-flex rounded-lg bg-muted p-1">
              {(
                [
                  { id: "ellipsis", label: "Ellipsis (•••)" },
                  { id: "eq", label: "Equalizer" },
                ] as { id: IdleIndicator; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setIdleIndicator(opt.id)}
                  className={cn(
                    "rounded-md px-3 py-1 text-xs font-medium cursor-pointer",
                    idleIndicator === opt.id ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {!isAndroid && (
            <>
              <Separator />

              <div className="flex items-center justify-between gap-4">
                <div>
                  <p id="setting-show-on-screen-deskthing-controls" className="text-sm font-medium">Show On-Screen DeskThing Controls</p>
                  <p className="text-xs text-muted-foreground">Off by default so DeskThing&apos;s built-in play/pause/volume controls stay uncluttered.</p>
                </div>
                <Switch aria-label="Show On-Screen DeskThing Controls" checked={showDeskThingControls} onCheckedChange={setShowDeskThingControls} />
              </div>
            </>
          )}
          </MoreOptions>
        </CardContent>
      </Card>

      {/* Lyrics */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Type className="h-4 w-4 text-primary" />
            Karaoke Lyrics
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p id="setting-lyrics-size" className="text-sm font-medium">Lyrics Size</p>
            </div>
            <div className="inline-flex rounded-lg bg-muted p-1">
              {(["sm", "md", "lg"] as LyricsSize[]).map((s) => (
                <button key={s} type="button" onClick={() => setLyricsSize(s)} className={cn("rounded-md px-3 py-1 text-xs font-medium uppercase cursor-pointer", lyricsSize === s ? "bg-background text-foreground shadow-xs" : "text-muted-foreground")}>
                  {s}
                </button>
              ))}
            </div>
          </div>
          <Separator />
          <div className="flex items-center justify-between gap-4">
            <div>
              <p id="setting-instrumental-ellipsis-interludes" className="text-sm font-medium">Instrumental Ellipsis Interludes (•••)</p>
              <p className="text-xs text-muted-foreground">Show 3-dot indicator during intros &amp; breaks.</p>
            </div>
            <Switch aria-label="Instrumental Ellipsis Interludes (•••)" checked={showKaraokeInterludes} onCheckedChange={setShowKaraokeInterludes} />
          </div>
        </CardContent>
      </Card>

      {/* Generic Desktop System Audio Visualizer (Opt-In) */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <AudioWaveform className="h-4 w-4 text-primary" />
              System Audio Visualizer
            </CardTitle>
            <Badge variant={visualizerActive ? "default" : "secondary"}>
              {visualizerActive ? "Live" : "Off"}
            </Badge>
          </div>
          <CardDescription>
            Optional audio spectrum analyzer that works with any audio playing on this device. Drives live FFT EQ bars and bass-reactive ambient pulses locally in memory — never records or stores audio.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p id="setting-visualizer-audio" className="text-sm font-medium">{isAndroid ? "Playing Audio" : "Desktop Audio Loopback"}</p>
              <p className="text-xs text-muted-foreground">
                {isAndroid
                  ? "Reads the audio your apps are playing. Android calls this microphone access, but Glint never uses the microphone."
                  : isTauriRuntime()
                  ? "Captures your default desktop audio output for live beat reactivity."
                  : 'Pick a screen or tab and check "Share system audio" to enable live beat reactivity.'}
              </p>
            </div>
            <Button
              variant={visualizerActive ? "destructive" : "default"}
              size="sm"
              className="rounded-full px-4"
              onClick={() => (visualizerActive ? stopVisualizer() : void startVisualizer())}
            >
              {visualizerActive ? "Stop" : "Enable"}
            </Button>
          </div>

          {visualizerError && <p className="text-xs text-amber-500">{visualizerError}</p>}

          {visualizerActive && (
            <div className="flex items-center justify-center rounded-xl border border-border/60 bg-muted/30 py-3">
              <EqualizerBars bars={16} className="h-8 gap-1" />
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Visualizer Sensitivity</span>
              <span className="font-mono">{visualizerSensitivity.toFixed(2)}×</span>
            </div>
            <Slider aria-label="Visualizer Sensitivity"
              value={[Math.round(visualizerSensitivity * 100)]}
              min={50}
              max={220}
              step={5}
              onValueChange={([v]) => setVisualizerSensitivity(v / 100)}
            />
          </div>

          <Separator />

          {/* Background Visualizer Picker */}
          <div className="space-y-2.5">
            <div>
              <p id="setting-background-visualizer" className="text-sm font-medium">Background Visualizer</p>
              <p className="text-xs text-muted-foreground">
                Choose a built-in audio-reactive effect or build a multi-layer custom visualizer.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              {BACKGROUND_EFFECT_OPTIONS.map((fx) => (
                <button
                  key={fx.id}
                  type="button"
                  title={fx.desc}
                  onClick={() => setBackgroundEffect(fx.id)}
                  className={cn(
                    "rounded-xl border px-2.5 py-2 text-xs font-medium cursor-pointer transition-colors text-left",
                    backgroundEffect === fx.id
                      ? "border-primary bg-primary/12 text-foreground"
                      : "border-border/70 text-muted-foreground hover:bg-accent/60"
                  )}
                >
                  <span className="block font-semibold">{fx.label}</span>
                  <span className="block truncate text-xs opacity-75">{fx.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {backgroundEffect !== "aurora" && (
          <MoreOptions label="Fine-tune this visualizer">
          {/* Per-Visualizer Custom Options (for Wave, Rings, Embers, Radial, Starfield, Neon Grid, Plasma Orb, Spectrum) */}
            <div className="space-y-3 rounded-2xl border border-border/60 bg-background/30 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Visualizer Tuning
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-xs"
                  onClick={resetVisualizerOptions}
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </Button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div className="space-y-1">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Speed</span>
                    <span className="font-mono">{visualizerOptions.speed.toFixed(1)}×</span>
                  </div>
                  <Slider aria-label="Speed"
                    value={[visualizerOptions.speed]}
                    min={0.3}
                    max={2.4}
                    step={0.1}
                    onValueChange={([v]) => setVisualizerOptions({ speed: v })}
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Intensity</span>
                    <span className="font-mono">{visualizerOptions.intensity.toFixed(1)}×</span>
                  </div>
                  <Slider aria-label="Intensity"
                    value={[visualizerOptions.intensity]}
                    min={0.3}
                    max={2.4}
                    step={0.1}
                    onValueChange={([v]) => setVisualizerOptions({ intensity: v })}
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Density</span>
                    <span className="font-mono">{visualizerOptions.density.toFixed(1)}×</span>
                  </div>
                  <Slider aria-label="Density"
                    value={[visualizerOptions.density]}
                    min={0.4}
                    max={2.0}
                    step={0.1}
                    onValueChange={([v]) => setVisualizerOptions({ density: v })}
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Glow</span>
                    <span className="font-mono">{Math.round(visualizerOptions.glow * 100)}%</span>
                  </div>
                  <Slider aria-label="Glow"
                    value={[visualizerOptions.glow]}
                    min={0.3}
                    max={1.5}
                    step={0.05}
                    onValueChange={([v]) => setVisualizerOptions({ glow: v })}
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Stroke</span>
                    <span className="font-mono">{visualizerOptions.lineWidth.toFixed(1)}px</span>
                  </div>
                  <Slider aria-label="Stroke"
                    value={[visualizerOptions.lineWidth]}
                    min={1}
                    max={6}
                    step={0.5}
                    onValueChange={([v]) => setVisualizerOptions({ lineWidth: v })}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">Colors:</span>
                  {(
                    [
                      { id: "album", label: "Album Art" },
                      { id: "accent", label: "Accent" },
                      { id: "rainbow", label: "Rainbow" },
                      { id: "custom", label: "Custom" },
                    ] as { id: VisualizerColorMode; label: string }[]
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setVisualizerOptions({ colorMode: m.id })}
                      className={cn(
                        "rounded-lg border px-2 py-1 text-xs font-medium cursor-pointer",
                        visualizerOptions.colorMode === m.id
                          ? "border-primary bg-primary/15 text-foreground"
                          : "border-border/70 text-muted-foreground"
                      )}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                <VisualizerColorInputs />
              </div>
            </div>

          {/* Custom Visualizer Studio (Multi-Layer Builder + Import / Export) — shown only when Custom effect is selected */}
          {backgroundEffect === "custom" && <CustomVisualizerStudio />}

          {/* Background Spectrum Visualizer EQ Customizer — shown only when Spectrum is selected */}
          {backgroundEffect === "spectrum" && (
            <>
              <Separator />

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Background Spectrum EQ
                  </p>
              <Badge variant="secondary" className="text-xs capitalize">
                {eqPreset === "custom" ? "Custom Curve" : EQ_PRESETS[eqPreset].label}
              </Badge>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {(
                [
                  { id: "bars", label: "Bars" },
                  { id: "segmented", label: "LED" },
                  { id: "mirror", label: "Mirror" },
                  { id: "dots", label: "Dots" },
                  { id: "wave", label: "Curve" },
                ] as { id: EqStyle; label: string }[]
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setEqStyle(s.id)}
                  className={cn(
                    "rounded-lg border py-1.5 text-xs font-medium cursor-pointer transition-colors",
                    eqStyle === s.id
                      ? "border-primary bg-primary/15 text-foreground"
                      : "border-border/70 text-muted-foreground hover:bg-accent/50"
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-border/60 bg-muted/20 p-3">
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Bar Count</span>
                  <span className="font-mono">{eqBarCount}</span>
                </div>
                <Slider aria-label="Bar Count"
                  value={[eqBarCount]}
                  min={16}
                  max={64}
                  step={4}
                  onValueChange={([v]) => setEqBarCount(v)}
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">Mirrored Symmetry</span>
                <Switch aria-label="Mirrored Symmetry" checked={eqMirrored} onCheckedChange={setEqMirrored} />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">Peak Hold Caps</span>
                <Switch aria-label="Peak Hold Caps" checked={eqPeakCaps} onCheckedChange={setEqPeakCaps} />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(EQ_PRESETS) as Exclude<EqPreset, "custom">[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setEqPreset(id)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-medium cursor-pointer transition-colors",
                    eqPreset === id
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border/70 text-muted-foreground hover:bg-accent/50"
                  )}
                >
                  {EQ_PRESETS[id].label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 rounded-xl border border-border/60 bg-muted/20 p-3">
              {EQ_BAND_LABELS.map((label, idx) => (
                <div key={label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-foreground/85">{label}</span>
                    <span className="font-mono text-muted-foreground">
                      {eqBands[idx].toFixed(2)}×
                    </span>
                  </div>
                  <Slider aria-label={label}
                    value={[Math.round(eqBands[idx] * 100)]}
                    min={20}
                    max={220}
                    step={5}
                    onValueChange={([v]) => setEqBand(idx, v / 100)}
                  />
                </div>
              ))}
            </div>
              </div>
            </>
          )}
          </MoreOptions>
          )}
        </CardContent>
      </Card>

      {/* Shizuku Privileged Mode (Android only) */}
      {isAndroid && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ShieldCheck className="h-4 w-4 text-primary" />
                  Shizuku Privileged Mode
                </CardTitle>
                <CardDescription>
                  Unlock 1-tap media permission grant, live Bluetooth/DAC codec HUD, battery whitelist, and Dock Mode Do Not Disturb without root.
                </CardDescription>
              </div>
              <Badge
                variant={shizukuStatus?.granted ? "default" : "secondary"}
                className="shrink-0 text-xs uppercase"
              >
                {shizukuStatus?.granted
                  ? shizukuStatus.mode === "root"
                    ? "Root · UID 0"
                    : "ADB · UID 2000"
                  : shizukuStatus?.binderReady
                  ? "Authorize"
                  : shizukuStatus?.installed
                  ? "Not Running"
                  : "Not Installed"}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {!shizukuStatus?.granted ? (
                <Button
                  size="sm"
                  disabled={!shizukuStatus?.binderReady}
                  onClick={() => {
                    const ok = getAndroidBridge()?.requestShizukuPermission?.();
                    setShizukuMsg(
                      ok
                        ? "Requested Shizuku authorization — approve the system prompt."
                        : "Start Shizuku first via Wireless Debugging or ADB."
                    );
                    window.setTimeout(refreshShizuku, 1200);
                  }}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Authorize Shizuku
                </Button>
              ) : (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const res = parseShizukuExec(
                        getAndroidBridge()?.shizukuGrantNotificationAccess?.()
                      );
                      setShizukuMsg(
                        res.ok
                          ? "Media Listener access granted via Shizuku."
                          : `Failed: ${res.stderr || "unknown error"}`
                      );
                      refreshShizuku();
                    }}
                  >
                    1-Tap Media Access
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const res = parseShizukuExec(
                        getAndroidBridge()?.shizukuWhitelistBattery?.()
                      );
                      setShizukuMsg(
                        res.ok
                          ? "Glint whitelisted from Android battery optimization."
                          : `Failed: ${res.stderr || "unknown error"}`
                      );
                    }}
                  >
                    Whitelist Battery
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const res = parseShizukuExec(
                        getAndroidBridge()?.shizukuGrantOverlayPermission?.()
                      );
                      setShizukuMsg(
                        res.ok
                          ? "Overlay permission granted via Shizuku."
                          : `Failed: ${res.stderr || "unknown error"}`
                      );
                      refreshShizuku();
                    }}
                  >
                    Grant Overlay
                  </Button>
                </>
              )}
              <Button size="sm" variant="ghost" onClick={refreshShizuku}>
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </Button>
            </div>

            {shizukuMsg && (
              <p className="rounded-lg border border-border/60 bg-muted/40 px-3 py-2 text-xs text-foreground/85">
                {shizukuMsg}
              </p>
            )}

            {audioHud && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-muted/25 px-3 py-2.5 text-xs">
                <div>
                  <p className="font-medium text-foreground">Live Audio Signal HUD</p>
                  <p className="text-xs text-muted-foreground">
                    Output: {audioHud.outputDevice}
                    {audioHud.privileged ? " · Shizuku Hardware Readout" : " · Basic Output"}
                  </p>
                </div>
                <Badge variant="outline" className="font-mono text-xs">
                  {audioHud.badge}
                </Badge>
              </div>
            )}

            <Separator />

            <div className="flex items-center justify-between gap-4">
              <div>
                <p id="setting-immersive-dock-mode" className="text-sm font-medium">Immersive Dock Mode</p>
                <p className="text-xs text-muted-foreground">
                  Hide Android system bars and keep the screen awake while Ambient Player is open.
                </p>
              </div>
              <Switch aria-label="Immersive Dock Mode" checked={shizukuDockMode} onCheckedChange={setShizukuDockMode} />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <p id="setting-auto-do-not-disturb-in-dock-mode" className="text-sm font-medium">Auto Do Not Disturb in Dock Mode</p>
                <p className="text-xs text-muted-foreground">
                  Uses Shizuku to silence notifications while docked and restore them when you exit.
                </p>
              </div>
              <Switch aria-label="Auto Do Not Disturb in Dock Mode"
                checked={shizukuDockDnd}
                disabled={!shizukuStatus?.granted}
                onCheckedChange={setShizukuDockDnd}
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Cache & Updates */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base">
              <Database className="h-4 w-4 text-primary" />
              Local Cache &amp; Updates
            </CardTitle>
            <Badge variant="secondary">{cachedCount} cached · v{appVersion}</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p id="setting-clear-cached-lyrics" className="text-sm font-medium">Clear Cached Lyrics</p>
              <p className="text-xs text-muted-foreground">Keeps notes, bookmarks, and stats intact.</p>
            </div>
            <Button variant="outline" size="sm" onClick={handleClearCache}>
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </Button>
          </div>
          {!isAndroid && (
            <>
              <Separator />
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p id="setting-automatic-updates" className="text-sm font-medium">
                    Automatic Updates{" "}
                    <Badge variant="outline" className="ml-1.5 text-xs uppercase">
                      {enableDevUpdates ? "Dev Channel" : "Stable Channel"}
                    </Badge>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {updateStatus ??
                      (enableDevUpdates
                        ? "Checks glintmedia.app/updates/dev.json for dev prereleases."
                        : "Checks glintmedia.app/updates/stable.json for stable releases.")}
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={handleCheckForUpdates} disabled={checkingUpdate}>
                  {checkingUpdate ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                  Check
                </Button>
              </div>
              <Separator />
              <div className="space-y-2">
                <p id="setting-hotkeys" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <Keyboard className="h-3.5 w-3.5" />
                  Global Desktop Hotkeys
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div className="flex justify-between rounded-lg border bg-muted/30 px-2.5 py-1.5"><span>Play / Pause</span><kbd className="font-mono">Ctrl+Shift+Space</kbd></div>
                  <div className="flex justify-between rounded-lg border bg-muted/30 px-2.5 py-1.5"><span>Next</span><kbd className="font-mono">Ctrl+Shift+→</kbd></div>
                  <div className="flex justify-between rounded-lg border bg-muted/30 px-2.5 py-1.5"><span>Prev</span><kbd className="font-mono">Ctrl+Shift+←</kbd></div>
                </div>
              </div>
              <MoreOptions label="Update channel">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p id="setting-include-dev-prereleases" className="text-sm font-medium">Include Dev Prereleases</p>
                  <p className="text-xs text-muted-foreground">
                    Switch between the Stable channel and early Dev prerelease builds.
                  </p>
                </div>
                <Switch aria-label="Include Dev Prereleases" checked={enableDevUpdates} onCheckedChange={setEnableDevUpdates} />
              </div>
              </MoreOptions>
            </>
          )}
        </CardContent>
      </Card>

      <MoreOptions label="Media bridge details">
          {/* Companion Bridge & Local Server */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle id="setting-media-bridge" className="flex items-center gap-2 text-base">
                  <Radio className="h-4 w-4 text-primary" />
                  Companion Media Bridge &amp; Server
                </CardTitle>
                <Badge variant={isNativeBridge ? "default" : "secondary"}>
                  {isNativeBridge ? `Port ${serverPort} Active` : "Browser Preview"}
                </Badge>
              </div>
              <CardDescription>
                Reads Windows SMTC / Linux MPRIS and serves OBS (`/obs`) &amp; DeskThing (`/deskthing`) locally.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Active media source: <strong className="text-foreground">{sourceLabel}</strong>
            </CardContent>
          </Card>
      </MoreOptions>
        </TabsContent>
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
