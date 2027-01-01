import { useMemo, useState } from "react";
import { AppWindow, Heart, Library, ListMusic, Maximize2, Mic2, MonitorSmartphone, Music, SkipBack, SkipForward, X } from "lucide-react";
import { LocalCover } from "@/components/library/LocalCover";
import { useTrackFinder } from "@/components/library/useLibrary";
import { useSmartSongs } from "@/components/library/useSmartSongs";
import { PlayPauseButton } from "@/components/player/PlayPauseButton";
import { CrossfadeCover } from "@/components/shared/CrossfadeCover";
import { Button } from "@/components/ui/button";
import { LookPicker } from "@/components/views/LookPicker";
import { getCoverShapeClass } from "@/lib/coverShape";
import { allowOnPhone } from "@/lib/android/phone";
import { isAndroidRuntime, isMac } from "@/lib/runtime";
import { cn, formatDuration } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { useLibraryStore } from "@/store/libraryStore";
import { usePlayerStore } from "@/store/playerStore";
import { useServerStore } from "@/store/serverStore";

const UP_NEXT_ROWS = 4;

/** What's playing and what comes after it. */
export function NowPlayingSection({ className }: { className: string }) {
  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const sourceLabel = usePlayerStore((s) => s.sourceLabel);
  const queue = usePlayerStore((s) => s.queue);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const previousTrack = usePlayerStore((s) => s.previousTrack);
  const playQueueItem = usePlayerStore((s) => s.playQueueItem);
  const navigate = useAppStore((s) => s.navigate);
  const setAmbientOpen = useAppStore((s) => s.setAmbientOpen);
  const coverShape = useAppStore((s) => s.coverShape);
  if (!track) return null;

  const upNext = queue.slice(0, UP_NEXT_ROWS);
  return (
    <div className={cn("grid gap-4", upNext.length > 0 && "lg:grid-cols-[1.4fr_1fr]")}>
      <section aria-label="Now playing" className={cn("flex min-w-0 flex-col items-center gap-5 rounded-3xl p-5 text-center sm:flex-row sm:text-left", className)}>
        <div className={cn("h-40 w-40 shrink-0 overflow-hidden bg-muted shadow-lg", getCoverShapeClass(coverShape, isPlaying))}>
          <CrossfadeCover
            src={track.coverUrl}
            fallback={<div className="flex h-full w-full items-center justify-center text-3xl text-muted-foreground">♪</div>}
          />
        </div>
        <div className="w-full min-w-0 flex-1 space-y-4">
          <div>
            <p className="truncate text-xs font-semibold text-[color-mix(in_oklch,var(--primary)_80%,var(--foreground))]">
              {isPlaying ? "Now playing" : "Paused"} · {sourceLabel}
            </p>
            <h2 className="line-clamp-2 text-xl font-bold tracking-tight sm:text-2xl">{track.title}</h2>
            <p className="truncate text-sm text-muted-foreground">{track.artist}</p>
          </div>
          <div className="flex items-center justify-center gap-3 sm:justify-start">
            <Button variant="ghost" size="icon" title="Previous" className="rounded-full" onClick={previousTrack}><SkipBack /></Button>
            <PlayPauseButton isPlaying={isPlaying} onClick={togglePlay} />
            <Button variant="ghost" size="icon" title="Next" className="rounded-full" onClick={nextTrack}><SkipForward /></Button>
          </div>
          <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
            <Button variant="secondary" size="sm" className="rounded-full" onClick={() => navigate({ type: "lyrics" })}><Mic2 /> Karaoke</Button>
            <Button variant="secondary" size="sm" className="rounded-full" onClick={() => setAmbientOpen(true)}><Maximize2 /> Ambient player</Button>
          </div>
        </div>
      </section>

      {upNext.length > 0 && (
        <section aria-label="Up next" className={cn("min-w-0 rounded-3xl p-4", className)}>
          <h2 className="px-2 pb-1.5 text-base font-bold tracking-tight">Up next</h2>
          {upNext.map((item, idx) => (
            <button
              key={`${item.queueUid ?? item.id}-${idx}`}
              type="button"
              aria-label={`Play ${item.title} by ${item.artist}`}
              onClick={() => playQueueItem(idx)}
              className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-accent/60"
            >
              <span className="flex list-cover h-10 w-10 shrink-0 items-center justify-center overflow-hidden bg-muted text-muted-foreground">
                {item.coverUrl ? <img src={item.coverUrl} alt="" className="h-full w-full object-cover" /> : "♪"}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{item.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{item.artist}</span>
              </span>
              {item.durationMs > 0 && <span className="text-xs tabular-nums text-muted-foreground">{formatDuration(item.durationMs)}</span>}
            </button>
          ))}
        </section>
      )}
    </div>
  );
}

/** Shortcuts into the saved library. Hidden until it has music. */
export function LibraryShortcuts({ className }: { className: string }) {
  const hasMusic = useLibraryStore((s) => s.tracks.length > 0);
  const favorites = useLibraryStore((s) => s.favorites);
  const playlists = useLibraryStore((s) => s.playlists);
  const navigate = useAppStore((s) => s.navigate);
  const finder = useTrackFinder();
  const findSongs = useSmartSongs();
  const recent = useMemo(() => [...playlists].sort((a, b) => b.createdAt - a.createdAt).slice(0, 2), [playlists]);
  const server = useServerStore((s) => s.server);
  if (!hasMusic && !server) return null;

  const songs = (n: number) => `${n} ${n === 1 ? "song" : "songs"}`;
  const cards = [
    { key: "favorites", name: "Favorites", detail: songs(favorites.length), art: <Heart className="h-5 w-5 text-primary" />, page: { kind: "playlist" as const, id: null } },
    ...recent.map((p) => {
      const smart = p.rules && findSongs(p.rules);
      const cover = smart ? smart[0] : finder.resolve(p.tracks).find((r) => r.track)?.track;
      return {
        key: p.id,
        name: p.name,
        detail: songs((smart ?? p.tracks).length),
        art: cover ? <LocalCover track={cover} className="h-full w-full rounded-none" /> : <ListMusic className="h-5 w-5 text-primary" />,
        page: { kind: "playlist" as const, id: p.id },
      };
    }),
    hasMusic || !server
      ? { key: "albums", name: "Albums", detail: "Browse your library", art: <Library className="h-5 w-5 text-primary" />, page: { kind: "albums" as const } }
      : { key: "server", name: "Albums", detail: `On ${server.name}`, art: <Library className="h-5 w-5 text-primary" />, page: { kind: "server" as const, page: { kind: "albums" as const } } },
  ];
  return (
    <section aria-label="Your library" className="space-y-3">
      <h2 className="px-1 text-lg font-semibold tracking-tight">Your library</h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((card) => (
          <button
            key={card.key}
            type="button"
            onClick={() => navigate({ type: "library", page: card.page })}
            className={cn("flex min-w-0 cursor-pointer items-center gap-3 rounded-2xl p-3 text-left hover:bg-accent/50", className)}
          >
            <span className="flex list-cover h-12 w-12 shrink-0 items-center justify-center overflow-hidden bg-primary/15">{card.art}</span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{card.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{card.detail}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** The first-launch choices. */
export function WelcomeSection({ className }: { className: string }) {
  const navigate = useAppStore((s) => s.navigate);
  const finishWelcome = useAppStore((s) => s.finishWelcome);
  const needsAccess = usePlayerStore((s) => s.androidNeedsPermission);
  const [following, setFollowing] = useState(false);
  const isAndroid = isAndroidRuntime();

  const choices = [
    {
      icon: Music,
      title: "Play my music",
      text: isAndroid ? "Songs stored on this phone" : "Folders of songs on this computer",
      onClick: () => {
        finishWelcome();
        navigate({ type: "library" });
      },
    },
    {
      icon: AppWindow,
      title: "Follow another app",
      text: isMac() ? "Spotify, Apple Music, VLC and music sites" : "Spotify, TIDAL, VLC and more",
      onClick: () => {
        if (isAndroid && needsAccess) void allowOnPhone("notifications");
        setFollowing(true);
      },
    },
    ...(isAndroid
      ? []
      : [{
          icon: MonitorSmartphone,
          title: "Connect a screen",
          text: "A phone, tablet or Car Thing",
          onClick: () => {
            finishWelcome();
            navigate({ type: "settings", tab: "deskthing" });
          },
        }]),
  ];
  return (
    <section aria-label="Get started" className={cn("space-y-4 rounded-3xl p-5 sm:p-6", className)}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">How do you want to start?</h2>
          <p className="text-sm text-muted-foreground">You can use all of these later, too.</p>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Close" className="rounded-full" onClick={finishWelcome}><X /></Button>
      </div>
      <div className={cn("grid gap-3", choices.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
        {choices.map((choice) => (
          <button
            key={choice.title}
            type="button"
            onClick={choice.onClick}
            className="flex cursor-pointer items-center gap-3 rounded-2xl border border-border/70 bg-background/40 p-4 text-left hover:border-primary/50 hover:bg-accent/50 sm:flex-col sm:items-start"
          >
            <choice.icon className="h-6 w-6 shrink-0 text-primary" />
            <span>
              <span className="block text-sm font-semibold">{choice.title}</span>
              <span className="block text-xs text-muted-foreground">{choice.text}</span>
            </span>
          </button>
        ))}
      </div>
      {following && (
        <p role="status" className="rounded-xl bg-primary/10 px-4 py-3 text-sm">
          {isAndroid && needsAccess
            ? "Turn on notification access for Glint, then press play in your music app. Glint shows the song here."
            : isMac()
              ? "Press play in Spotify, Apple Music, VLC or on a music site, and choose Allow when macOS asks. Glint shows the song here."
              : "Press play in your music app. Glint shows the song here by itself."}
        </p>
      )}
      <LookPicker />
    </section>
  );
}
