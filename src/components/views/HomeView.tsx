import { useState } from "react";
import {
  BarChart3,
  ExternalLink,
  Headphones,
  Loader2,
  Maximize2,
  Mic2,
  PictureInPicture2,
  Pin,
  Play,
  Plus,
  Radio,
  Tablet,
  Trash2,
  Tv,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AmbientBackdrop } from "@/components/shared/AmbientBackdrop";
import { LocalMusicSection } from "@/components/views/LocalMusicSection";
import { getCoverShapeClass } from "@/lib/coverShape";
import {
  getAndroidBridge,
  getShizukuStatus,
  isAndroidRuntime,
  isMainWindow,
  openExternalUrl,
  parseShizukuExec,
} from "@/lib/runtime";
import { cn, formatDuration } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { useExtrasStore } from "@/store/extrasStore";
import { usePlayerStore } from "@/store/playerStore";

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export function HomeView() {
  const navigate = useAppStore((s) => s.navigate);
  const setAmbientOpen = useAppStore((s) => s.setAmbientOpen);
  const setMiniMode = useAppStore((s) => s.setMiniMode);
  const dynamicColors = useAppStore((s) => s.dynamicColors);
  const uiStyle = useAppStore((s) => s.uiStyle);
  const coverShape = useAppStore((s) => s.coverShape);

  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isNativeBridge = usePlayerStore((s) => s.isNativeBridge);
  const androidNeedsPermission = usePlayerStore((s) => s.androidNeedsPermission);
  const soloistStatus = usePlayerStore((s) => s.soloistStatus);
  const isAndroid = isAndroidRuntime();
  const loadPreviewTrack = usePlayerStore((s) => s.loadPreviewTrack);
  const playTrackUri = usePlayerStore((s) => s.playTrackUri);
  const addToQueue = usePlayerStore((s) => s.addToQueue);

  const history = useExtrasStore((s) => s.listeningHistory);
  const pinnedCollections = useExtrasStore((s) => s.pinnedCollections);
  const pinSpotifyLink = useExtrasStore((s) => s.pinSpotifyLink);
  const unpinCollection = useExtrasStore((s) => s.unpinCollection);
  const recentLocal = [...history].reverse().slice(0, 10);

  const [demoTitle, setDemoTitle] = useState("Blinding Lights");
  const [demoArtist, setDemoArtist] = useState("The Weeknd");
  const [pinInput, setPinInput] = useState("");
  const [pinning, setPinning] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinInput.trim() || pinning) return;
    setPinning(true);
    setPinError(null);
    const res = await pinSpotifyLink(pinInput);
    setPinning(false);
    if (res.ok) {
      setPinInput("");
    } else {
      setPinError(res.error ?? "Could not pin link.");
    }
  };

  const isGlass = uiStyle === "glass";

  return (
    <div className="relative min-h-full overflow-hidden">
      {isGlass ? (
        <AmbientBackdrop
          coverUrl={dynamicColors ? track?.coverUrl : undefined}
          isPlaying={isPlaying}
          className="fixed opacity-65"
        />
      ) : (
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[400px] overflow-hidden">
          {dynamicColors && track?.coverUrl && (
            <div
              className="absolute -inset-20 bg-cover bg-center opacity-20 blur-3xl saturate-200 transition-all duration-1000"
              style={{ backgroundImage: `url(${track.coverUrl})` }}
            />
          )}
          <div
            className="absolute -top-24 -left-20 h-96 w-96 rounded-full opacity-35 blur-3xl"
            style={{ background: "radial-gradient(circle, var(--primary) 0%, transparent 70%)" }}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-background/55 to-background" />
        </div>
      )}

      <div className="relative z-10 space-y-7 p-4 sm:p-6">
        <div className="pt-1">
          <h1 className="text-2xl sm:text-4xl font-bold tracking-tight">{getGreeting()}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Ambient player, live lyrics, and widgets for whatever&apos;s playing.
          </p>
        </div>

        {isAndroid && androidNeedsPermission && (
          <section className={cn("rounded-3xl border border-primary/40 p-5 space-y-3", isGlass ? "glass-panel" : "bg-primary/10")}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <h2 className="text-base font-semibold">Enable Android Media Access</h2>
                <p className="text-xs text-muted-foreground">
                  Allow Glint Notification Access so it can read live playback, cover art, and controls from Spotify, YouTube Music, TIDAL, VLC, and other apps on this device.
                </p>
              </div>
              <Button
                size="sm"
                className="rounded-full"
                onClick={() => {
                  const status = getShizukuStatus();
                  if (status?.granted) {
                    const res = parseShizukuExec(
                      getAndroidBridge()?.shizukuGrantNotificationAccess?.()
                    );
                    if (res.ok) return;
                  }
                  getAndroidBridge()?.openNotificationAccessSettings();
                }}
              >
                Grant Media Access
              </Button>
            </div>
          </section>
        )}

        {!track && (
          <section className={cn("rounded-3xl p-5 sm:p-6 space-y-4", isGlass ? "glass-panel" : "border bg-card shadow-sm")}>
            <div className="flex items-start gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary">
                <Radio className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg font-semibold">
                  {isAndroid
                    ? "Play any music on this device"
                    : isNativeBridge
                    ? "Play any song in your media player"
                    : "Browser Preview Mode"}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {isAndroid
                    ? "Glint reads live playback directly from Android media apps (Spotify, YouTube Music, TIDAL, VLC, Apple Music, and more)."
                    : isNativeBridge
                    ? "Glint automatically reads live playback from Spotify, TIDAL, VLC, Windows Media Player, browsers, and more via Windows SMTC / Linux MPRIS and serves it to OBS and DeskThing on port 4190."
                    : "In the desktop app, Glint detects active playback from Spotify, TIDAL, VLC, Windows Media Player, and more automatically. Load a preview track below to test OBS, DeskThing, and karaoke lyrics right here:"}
                </p>
              </div>
            </div>

            {!isNativeBridge && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (demoTitle.trim() && demoArtist.trim()) {
                    loadPreviewTrack(demoTitle.trim(), demoArtist.trim());
                  }
                }}
                className="flex flex-col sm:flex-row gap-2 pt-1"
              >
                <Input value={demoTitle} onChange={(e) => setDemoTitle(e.target.value)} placeholder="Song title..." className="flex-1" />
                <Input value={demoArtist} onChange={(e) => setDemoArtist(e.target.value)} placeholder="Artist..." className="flex-1" />
                <Button type="submit" className="rounded-full px-5">
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Preview Track
                </Button>
              </form>
            )}
          </section>
        )}

        {isMainWindow() && <LocalMusicSection className={isGlass ? "glass-panel" : "border bg-card shadow-sm"} />}

        {/* Pinned Playlists & Albums (Zero-Quota 1-Click Soloist Launch) */}
        <section className={cn("rounded-3xl p-4 sm:p-5 space-y-4", isGlass ? "glass-panel" : "border bg-card shadow-sm")}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold tracking-tight">
                <Pin className="h-4 w-4 text-primary" />
                Pinned Playlists &amp; Albums
              </h2>
              <p className="text-xs text-muted-foreground">
                {isAndroid
                  ? "Paste any Spotify playlist, album, artist, or track link to open it in 1 tap."
                  : "Paste any Spotify playlist, album, artist, or track link to launch in 1 click on Soloist (zero API quota)."}
              </p>
            </div>
            <form onSubmit={handlePinSubmit} className="flex items-center gap-2 w-full sm:w-auto sm:min-w-[320px]">
              <Input
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="Paste Spotify playlist or album URL..."
                className="h-8 text-xs flex-1"
              />
              <Button type="submit" size="sm" className="h-8 rounded-full px-3.5 text-xs shrink-0" disabled={pinning}>
                {pinning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Pin
              </Button>
            </form>
          </div>

          {pinError && <p className="text-xs text-destructive">{pinError}</p>}

          {pinnedCollections.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-border/70 px-4 py-6 text-center text-xs text-muted-foreground">
              No pinned playlists or albums yet. Copy a share link from Spotify and paste it above!
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {pinnedCollections.map((item) => (
                <div
                  key={item.uri}
                  className="group relative flex items-center gap-3 rounded-2xl border border-border/60 bg-background/40 p-2.5 hover:border-primary/40 transition-colors"
                >
                  <div className="relative h-14 w-14 shrink-0 overflow-hidden bg-muted/50 rounded-xl">
                    <div className={cn("h-full w-full overflow-hidden", getCoverShapeClass(coverShape, false))}>
                      {item.coverUrl ? (
                        <img
                          src={item.coverUrl}
                          alt=""
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-lg text-muted-foreground">♪</div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                      title={soloistStatus === "connected" ? "Play on Soloist" : "Open link"}
                      onClick={() => {
                        if (soloistStatus === "connected") playTrackUri(item.uri);
                        else openExternalUrl(item.spotifyUrl);
                      }}
                    >
                      <Play className="h-5 w-5 fill-white text-white ml-0.5" />
                    </button>
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold leading-tight">{item.title}</p>
                    <span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {item.kind}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="h-7 w-7 rounded-full text-primary hover:bg-primary/15"
                      title={soloistStatus === "connected" ? "Play on Soloist" : "Open link"}
                      onClick={() => {
                        if (soloistStatus === "connected") playTrackUri(item.uri);
                        else openExternalUrl(item.spotifyUrl);
                      }}
                    >
                      <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                    </Button>
                    {item.kind === "track" && soloistStatus === "connected" && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="h-7 w-7 rounded-full"
                        title="Add to queue"
                        onClick={() => addToQueue(item.uri)}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="h-7 w-7 rounded-full"
                      title="Open link"
                      onClick={() => openExternalUrl(item.spotifyUrl)}
                    >
                      <ExternalLink className="h-3 w-3" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="h-7 w-7 rounded-full text-muted-foreground hover:text-destructive"
                      title="Unpin"
                      onClick={() => unpinCollection(item.uri)}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Feature Launch Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {[
            ...(!isAndroid
              ? [
                  {
                    title: "OBS Widget Studio",
                    desc: "5 transparent Browser Source layouts",
                    icon: Tv,
                    grad: "from-emerald-500 to-teal-600",
                    border: "hover:border-emerald-400/50",
                    onClick: () => navigate({ type: "obs" }),
                  },
                  {
                    title: "DeskThing (800×480)",
                    desc: "Car Thing touch UI & local API",
                    icon: Tablet,
                    grad: "from-sky-500 to-indigo-600",
                    border: "hover:border-sky-400/50",
                    onClick: () => navigate({ type: "deskthing" }),
                  },
                ]
              : []),
            {
              title: "Karaoke Lyrics",
              desc: "Word-by-word sweep & lyric cards",
              icon: Mic2,
              grad: "from-violet-500 to-fuchsia-600",
              border: "hover:border-violet-400/50",
              onClick: () => navigate({ type: "lyrics" }),
            },
            {
              title: "Ambient Fullscreen",
              desc: "Glass panels & album-art glow",
              icon: Maximize2,
              grad: "from-rose-500 to-orange-500",
              border: "hover:border-rose-400/50",
              onClick: () => setAmbientOpen(true),
            },
            ...(!isAndroid
              ? [
                  {
                    title: "Mini Glass Widget",
                    desc: "Always-on-top floating lyric bar",
                    icon: PictureInPicture2,
                    grad: "from-amber-500 to-yellow-600",
                    border: "hover:border-amber-400/50",
                    onClick: () => setMiniMode(true),
                  },
                ]
              : []),
            {
              title: "Stats",
              desc: "100% local listening stats",
              icon: BarChart3,
              grad: "from-pink-500 to-rose-600",
              border: "hover:border-pink-400/50",
              onClick: () => navigate({ type: "stats" }),
            },
          ].map((card) => (
            <button
              key={card.title}
              type="button"
              onClick={card.onClick}
              className={cn(
                "group rounded-2xl p-4 text-left transition-all hover:scale-[1.01] hover:shadow-lg cursor-pointer",
                isGlass ? `glass-panel ${card.border}` : "border bg-card hover:bg-accent/50"
              )}
            >
              <div className="flex items-center gap-3.5">
                <div className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-md", card.grad)}>
                  <card.icon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="font-semibold text-sm">{card.title}</p>
                  <p className="text-xs text-muted-foreground truncate">{card.desc}</p>
                </div>
              </div>
            </button>
          ))}
        </section>

        {/* Recent Local Sessions */}
        <section className={cn("space-y-3", isGlass && "glass-panel rounded-3xl p-4 sm:p-5")}>
          <div className="flex items-center justify-between px-1">
            <h2 className="text-lg font-semibold tracking-tight">Recent Sessions</h2>
            {recentLocal.length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => navigate({ type: "stats" })}>
                View All Stats
              </Button>
            )}
          </div>
          {recentLocal.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-8 text-center text-muted-foreground">
              <Headphones className="h-8 w-8 opacity-40" />
              <p className="text-sm">Songs played for 20+ seconds are logged locally here.</p>
            </div>
          ) : (
            <div className="space-y-1">
              {recentLocal.map((item, idx) => (
                <div key={`${item.trackId}-${idx}`} className="flex items-center gap-3 rounded-xl px-2.5 py-2 hover:bg-accent/50">
                  <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-muted">
                    {item.albumArt ? <img src={item.albumArt} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">♪</div>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{item.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{item.artist}</p>
                  </div>
                  <span className="text-xs tabular-nums text-muted-foreground">{formatDuration(item.durationMs)}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
