import { useState } from "react";
import {
  BarChart3,
  Headphones,
  Maximize2,
  Mic2,
  PictureInPicture2,
  Play,
  Radio,
  Sparkles,
  Tablet,
  Tv,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AmbientBackdrop } from "@/components/shared/AmbientBackdrop";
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

  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isNativeBridge = usePlayerStore((s) => s.isNativeBridge);
  const loadPreviewTrack = usePlayerStore((s) => s.loadPreviewTrack);

  const history = useExtrasStore((s) => s.listeningHistory);
  const recentLocal = [...history].reverse().slice(0, 10);

  const [demoTitle, setDemoTitle] = useState("Blinding Lights");
  const [demoArtist, setDemoArtist] = useState("The Weeknd");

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
          <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/15 px-2.5 py-0.5 text-[11px] font-medium text-primary mb-2 backdrop-blur-md">
            <Sparkles className="h-3 w-3" />
            DeskThing &amp; OBS Companion · {isGlass ? "Studio Glass" : "Material You"}
          </div>
          <h1 className="text-2xl sm:text-4xl font-bold tracking-tight">{getGreeting()}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Zero-quota desktop companion for Spotify, DeskThing (800×480), and OBS Browser Sources.
          </p>
        </div>

        {!track && (
          <section className={cn("rounded-3xl p-5 sm:p-6 space-y-4", isGlass ? "glass-panel" : "border bg-card shadow-sm")}>
            <div className="flex items-start gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary">
                <Radio className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg font-semibold">
                  {isNativeBridge ? "Play any song in Spotify Desktop" : "Browser Preview Mode"}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {isNativeBridge
                    ? "Glint automatically reads live playback via Windows SMTC / Linux MPRIS and serves it to OBS and DeskThing on port 4190."
                    : "In the native Windows Tauri app, Glint hooks straight into Spotify Desktop automatically. Load a preview track below to test OBS, DeskThing, and karaoke lyrics right here:"}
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

        {/* Feature Launch Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {[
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
            {
              title: "Mini Glass Widget",
              desc: "Always-on-top floating lyric bar",
              icon: PictureInPicture2,
              grad: "from-amber-500 to-yellow-600",
              border: "hover:border-amber-400/50",
              onClick: () => setMiniMode(true),
            },
            {
              title: "Wrapped Anytime",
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
