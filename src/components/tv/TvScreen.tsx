import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@/lib/ipc";
import { ChevronLeft, ChevronRight, ListMusic, Maximize, Mic2, Monitor, Moon, Palette, Pause, Play, QrCode as QrCodeIcon, SkipBack, SkipForward, Sparkles, Trophy, Turtle, UserRound, Wand2, WifiOff, X } from "lucide-react";
import { ScreenWeather } from "@/components/party/AmbientWeather";
import { AmbientBackdrop, preloadAlbumVisuals } from "@/components/shared/AmbientBackdrop";
import { CrossfadeCover } from "@/components/shared/CrossfadeCover";
import { FadeSwap } from "@/components/shared/FadeSwap";
import { QrCode } from "@/components/shared/QrCode";
import { useReconnecting } from "@/components/shared/ReconnectingNotice";
import { SingleLineKaraoke } from "@/components/shared/SingleLineKaraoke";
import { SyncedLyrics } from "@/components/shared/SyncedLyrics";
import { VinylRecord } from "@/components/shared/VinylRecord";
import { TvKaraoke } from "@/components/tv/TvKaraoke";
import { TvLibrary } from "@/components/tv/TvLibrary";
import { TvQuiz } from "@/components/tv/TvQuiz";
import { ScrollArea } from "@/components/ui/scroll-area";
import { type KeptAwake, useKeepAwake } from "@/hooks/useKeepAwake";
import { useLyrics } from "@/hooks/useLyrics";
import { useMusicPulse } from "@/hooks/useMusicPulse";
import { useShownTrack } from "@/hooks/useShownTrack";
import { remote } from "@/lib/companion/client";
import { fetchWithin } from "@/lib/companion/connection";
import { coverReady } from "@/lib/coverReady";
import { getCoverShapeClass } from "@/lib/coverShape";
import { lookFrom, lookPrefs, sameLook, type SavedLook } from "@/lib/looks";
import { useReducedMotion } from "@/lib/motion";
import { isDemoMode, isTauriRuntime, isTvWindow } from "@/lib/runtime";
import { STARTER_LOOKS } from "@/lib/starterLooks";
import { requesterOf, type ShownRequests, shownRequests } from "@/lib/stream/requests";
import { clockSpot, DRIFT_EVERY, driftAt, inLines, moveInRows, TV_LAYOUTS, type TvLayout, tvKey, tvStage } from "@/lib/tv";
import { cn, formatDuration, formatLength } from "@/lib/utils";
import { BACKGROUND_EFFECT_OPTIONS, UI_STYLE_OPTIONS, useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";
import { useStreamStore } from "@/store/streamStore";
import "./tv.css";

/** A menu left open would burn in too. */
const MENU_CLOSES_AFTER = 20_000;
/** Choosing takes longer. */
const LIBRARY_CLOSES_AFTER = 60_000;
const MOUSE_HIDES_AFTER = 3000;
const UP_NEXT_EVERY = 30_000;
const REQUESTS_EVERY = 5000;

const isWebPage = () => !isTauriRuntime() && !isDemoMode();

/** Counts up while the page is open. */
function useSteps(everyMs: number): number {
  const [step, setStep] = useState(() => Math.floor(Date.now() / everyMs));
  useEffect(() => {
    // Looking often also works after the device slept
    const timer = window.setInterval(() => setStep(Math.floor(Date.now() / everyMs)), Math.min(everyMs, 1000));
    return () => window.clearInterval(timer);
  }, [everyMs]);
  return step;
}

/** How long it has been quiet. `wake` starts over. */
function useQuiet(isPlaying: boolean, song: string | undefined) {
  const since = useRef(Date.now());
  const [quietMs, setQuietMs] = useState(0);
  const wake = useCallback(() => {
    since.current = Date.now();
    setQuietMs(0);
  }, []);
  useEffect(() => {
    wake();
    if (isPlaying) return;
    const timer = window.setInterval(() => setQuietMs(Date.now() - since.current), 1000);
    return () => window.clearInterval(timer);
  }, [isPlaying, song, wake]);
  return { quietMs, wake };
}

interface NextSong {
  title: string;
  artist: string;
}

/** The next song, if the player says what it is. */
function useUpNext(): NextSong | null {
  const own = usePlayerStore((s) => s.queue[0]);
  const song = usePlayerStore((s) => s.track?.id);
  const [shared, setShared] = useState<NextSong | null>(null);
  useEffect(() => {
    if (!isWebPage()) return;
    let cancelled = false;
    setShared(null);
    const ask = () =>
      remote.queue(0, 1).then(
        (queue) => !cancelled && setShared((queue.known && queue.items[0]) || null),
        () => {}
      );
    void ask();
    const timer = window.setInterval(() => !document.hidden && void ask(), UP_NEXT_EVERY);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [song]);
  return shared ?? own ?? null;
}

/** Song requests, which only the main window and the server have. */
function useRequests(): ShownRequests {
  const own = useStreamStore((s) => s.requests);
  const song = usePlayerStore((s) => s.track?.id);
  const [shared, setShared] = useState<ShownRequests | null>(null);
  useEffect(() => {
    if (isDemoMode()) return;
    let cancelled = false;
    const ask = async () => {
      try {
        const requests = isTauriRuntime()
          ? await invoke<ShownRequests>("get_stream_requests")
          : await fetchWithin(3000, "/api/requests").then(async (res) => (res.ok ? ((await res.json()) as { requests: ShownRequests }).requests : null));
        if (!cancelled && requests) setShared(requests);
      } catch {
        // Asked again soon
      }
    };
    void ask();
    const timer = window.setInterval(() => !document.hidden && void ask(), REQUESTS_EVERY);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [song]);
  return useMemo(() => shared ?? shownRequests(own), [shared, own]);
}

function RequestedBy({ user, size, className }: { user: string; size: number; className?: string }) {
  return (
    <span
      className={cn("inline-flex max-w-full items-center gap-[0.35em] rounded-full bg-primary/15 px-[0.75em] py-[0.18em] font-medium text-primary", className)}
      style={{ fontSize: `calc(var(--tv) * ${size})` }}
    >
      <UserRound className="h-[0.95em] w-[0.95em] shrink-0" aria-hidden />
      <span className="truncate">Requested by {user}</span>
    </span>
  );
}

function Cover() {
  const shape = useAppStore((s) => (s.widgetLayout === "vinyl-card" ? "vinyl" : s.coverShape));
  const light = useAppStore((s) => s.tv.light);
  const coverUrl = useShownTrack()?.coverUrl;
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const pulse = useRef<HTMLDivElement>(null);
  useMusicPulse(pulse, isPlaying && !light);
  return (
    <div ref={pulse} className="cover-pulse shrink-0">
      <div aria-hidden className="cover-halo" />
      <div className="cover-swell">
        {shape === "vinyl" ? (
          <Record coverUrl={coverUrl} isPlaying={isPlaying} />
        ) : (
          <div className={`tv-cover bg-muted/60 text-muted-foreground ${getCoverShapeClass(shape)}`}>
            <CrossfadeCover src={coverUrl} fallback={<span aria-hidden className="flex h-full items-center justify-center">♪</span>} />
          </div>
        )}
      </div>
    </div>
  );
}

function Record({ coverUrl, isPlaying }: { coverUrl?: string | null; isPlaying: boolean }) {
  const progressRatio = usePlayerStore((s) => (s.track?.durationMs ? s.progressMs / s.track.durationMs : 0));
  return <VinylRecord coverUrl={coverUrl} isPlaying={isPlaying} progressRatio={progressRatio} discClassName="tv-cover overflow-visible! rounded-full" />;
}

function Progress() {
  const progressMs = usePlayerStore((s) => s.progressMs);
  const durationMs = usePlayerStore((s) => s.track?.durationMs ?? 0);
  if (!durationMs) return null;
  return (
    <div>
      <div className="tv-track">
        <div style={{ transform: `scaleX(${Math.min(1, progressMs / durationMs).toFixed(4)})` }} />
      </div>
      <div className="tv-small mt-[0.35em] flex justify-between tabular-nums">
        <span>{formatDuration(progressMs)}</span>
        <span>{formatLength(durationMs)}</span>
      </div>
    </div>
  );
}

function Song({ album = false, requests }: { album?: boolean; requests: ShownRequests }) {
  const track = useShownTrack();
  const requestedBy = requesterOf(requests, track);
  return (
    <FadeSwap id={track?.id ?? ""}>
      <h1 className="tv-title tv-clamp">{track?.title ?? "Nothing playing"}</h1>
      <p className="tv-artist tv-clamp" style={{ "--lines": 1 } as React.CSSProperties}>{track?.artist ?? "Choose music here, or play a song on your computer"}</p>
      {album && track?.album && track.album !== track.title && (
        <p className="tv-small tv-clamp" style={{ "--lines": 1 } as React.CSSProperties}>{track.album}</p>
      )}
      {requestedBy && <RequestedBy user={requestedBy} size={1.4} className="mt-[0.4em]" />}
    </FadeSwap>
  );
}

function UpNext({ requests }: { requests: ShownRequests }) {
  const next = useUpNext();
  if (!next) return null;
  const requestedBy = requesterOf(requests, next);
  return (
    <div className="flex flex-wrap items-center gap-x-[0.6em] gap-y-[0.25em]">
      <p className="tv-small tv-clamp" style={{ "--lines": 1 } as React.CSSProperties}>
        Up next: <strong className="font-semibold">{next.title}</strong> · {next.artist}
      </p>
      {requestedBy && <RequestedBy user={requestedBy} size={1.25} />}
    </div>
  );
}

/** Inside the panel with the song, so it never covers anything. */
function JukeboxQr({ url }: { url: string }) {
  return (
    <aside aria-label="Party Jukebox QR code" className="tv-qr">
      <div><QrCode value={url} label="Code for guests to add songs" className="h-full w-full" /></div>
      <p className="font-bold">Party Jukebox<span className="block font-normal opacity-75">Scan to add songs</span></p>
    </aside>
  );
}

function Stage({ layout, lyricLine, jukeboxUrl }: { layout: TvLayout; lyricLine: boolean; jukeboxUrl?: string | null }) {
  const { x, y } = driftAt(useSteps(DRIFT_EVERY));
  const animate = useAppStore((s) => s.animateWidgetLyrics && !s.tv.light);
  const requests = useRequests();
  const qr = jukeboxUrl && <JukeboxQr url={jukeboxUrl} />;
  return (
    <div className="tv-stage" data-layout={layout} data-qr={Boolean(qr)} style={{ transform: `translate(${x.toFixed(2)}%, ${y.toFixed(2)}%)` }}>
      {layout === "cover" && (
        <>
          <Cover />
          <div className="tv-info glass-panel">
            <Song album requests={requests} />
            {lyricLine && <div className="tv-one-line"><SingleLineKaraoke animate={animate} className="justify-start!" /></div>}
            <Progress />
            <UpNext requests={requests} />
            {qr}
          </div>
        </>
      )}
      {layout === "lyrics" && (
        <>
          <div className="tv-info glass-panel">
            <Cover />
            <div className="min-w-0 flex-1 space-y-[0.6em]">
              <Song requests={requests} />
              <Progress />
              <UpNext requests={requests} />
            </div>
            {qr}
          </div>
          <ScrollArea className="tv-lyrics"><SyncedLyrics className="tv-lines" /></ScrollArea>
        </>
      )}
      {layout === "visualizer" && (
        <div className="tv-info glass-panel">
          <Cover />
          <div className="min-w-0 flex-1 space-y-[0.4em]">
            <Song requests={requests} />
            <Progress />
          </div>
          {qr}
        </div>
      )}
    </div>
  );
}

/** A dim clock that moves each minute. */
function Idle({ clock, lost }: { clock: boolean; lost: boolean }) {
  const minute = useSteps(60_000);
  if (!clock) return <div className="tv-idle" />;
  const now = new Date();
  const { x, y } = clockSpot(minute);
  return (
    <div className="tv-idle">
      <div style={{ left: `${(5 + x * 90).toFixed(1)}%`, top: `${(6 + y * 88).toFixed(1)}%`, transform: `translate(${(-x * 100).toFixed(1)}%, ${(-y * 100).toFixed(1)}%)` }}>
        <p className="tv-clock">{now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</p>
        <p className="mt-[0.4em]">{now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</p>
        {lost && <p className="tv-small mt-[0.6em]">Can't reach Glint on your computer. This screen reconnects by itself.</p>}
      </div>
    </div>
  );
}

const AWAKE_NOTES: Record<KeptAwake, string | null> = {
  yes: null,
  video: "If this screen turns off by itself, turn off its sleep timer in the device's settings.",
  no: "This browser can't keep the screen on. Turn off the sleep timer in the device's settings.",
};

/** The code that lets guests add songs. */
interface Jukebox {
  on: boolean;
  url: string | null;
  turn: (on: boolean) => void;
}

function Menu({ kept, jukebox, onChoose, onQuiz, onKaraoke, onClose, onExit }: { kept: KeptAwake; jukebox?: Jukebox; onChoose: () => void; onQuiz: () => void; onKaraoke: () => void; onClose: () => void; onExit?: () => void }) {
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const { togglePlay, nextTrack, previousTrack } = usePlayerStore.getState();
  const { tv, setTv, uiStyle, setUiStyle, backgroundEffect, setBackgroundEffect, ambientMotion, looks, applyPrefs, currentPrefs, tvHasOwnLook, resetTvLook } = useAppStore();
  const still = useReducedMotion() || !ambientMotion;
  const play = useRef<HTMLButtonElement>(null);
  const choose = useRef<HTMLButtonElement>(null);
  // With nothing to play, choosing something comes first
  useEffect(() => (usePlayerStore.getState().track ? play : choose).current?.focus({ preventScroll: true }), []);

  const allLooks = useMemo<readonly SavedLook[]>(() => {
    const seen = new Set<string>();
    return [...looks, ...STARTER_LOOKS].filter((l) => {
      if (seen.has(l.id)) return false;
      seen.add(l.id);
      return true;
    });
  }, [looks]);

  const currentLook = lookFrom(currentPrefs(), "Current");
  const activeLookIndex = allLooks.findIndex((l) => sameLook(l, currentLook));
  const activeLook = activeLookIndex >= 0 ? allLooks[activeLookIndex] : null;

  const stepLook = (delta: 1 | -1) => {
    if (allLooks.length === 0) return;
    const nextIndex = activeLookIndex < 0
      ? (delta > 0 ? 0 : allLooks.length - 1)
      : (activeLookIndex + delta + allLooks.length) % allLooks.length;
    const chosen = allLooks[nextIndex];
    const state = useAppStore.getState();
    applyPrefs(lookPrefs(chosen, state, `look-${chosen.id}-${Date.now().toString(36)}`));
  };

  const following = <T extends { id: string }>(all: T[], id: string) => all[(all.findIndex((o) => o.id === id) + 1) % all.length];
  const nameOf = (all: { id: string; label: string }[], id: string) => all.find((o) => o.id === id)?.label;
  const canFill = !isTauriRuntime() && document.fullscreenEnabled && !document.fullscreenElement;
  const notes = [still && "Visualizers are off, because this device or Glint is set to show less motion.", AWAKE_NOTES[kept]].filter(Boolean);

  return (
    <div role="dialog" aria-label="Controls" className="tv-menu solid-panel shadow-2xl" onClick={(e) => e.stopPropagation()}>
      <div data-tv-row>
        <button type="button" aria-label="Previous" onClick={() => void previousTrack()}><SkipBack /></button>
        <button ref={play} type="button" aria-label={isPlaying ? "Pause" : "Play"} onClick={() => void togglePlay()}>{isPlaying ? <Pause /> : <Play />}</button>
        <button type="button" aria-label="Next" onClick={() => void nextTrack()}><SkipForward /></button>
      </div>
      <div data-tv-row>
        <button ref={choose} type="button" onClick={onChoose}><ListMusic /> Choose music</button>
        <button type="button" onClick={onQuiz}><Trophy /> Guess the song</button>
        <button type="button" onClick={onKaraoke}><Mic2 /> Karaoke night</button>
      </div>
      <div data-tv-row role="group" aria-label="Layout">
        {TV_LAYOUTS.map((l) => (
          <button key={l.id} type="button" aria-pressed={tv.layout === l.id} onClick={() => setTv({ layout: l.id })}>{l.label}</button>
        ))}
      </div>
      {allLooks.length > 0 && (
        <div data-tv-row role="group" aria-label="Look">
          <button type="button" aria-label="Previous look" onClick={() => stepLook(-1)}><ChevronLeft /></button>
          <button type="button" onClick={() => stepLook(1)}><Wand2 /> Look: {activeLook?.name ?? "Custom"}</button>
          <button type="button" aria-label="Next look" onClick={() => stepLook(1)}><ChevronRight /></button>
        </div>
      )}
      <div data-tv-row>
        <button type="button" onClick={() => setUiStyle(following(UI_STYLE_OPTIONS, uiStyle).id)}><Palette /> Theme: {UI_STYLE_OPTIONS.find((o) => o.id === uiStyle)?.shortLabel}</button>
        <button type="button" onClick={() => setBackgroundEffect(following(BACKGROUND_EFFECT_OPTIONS, backgroundEffect).id)}><Sparkles /> Background: {nameOf(BACKGROUND_EFFECT_OPTIONS, backgroundEffect)}</button>
        {isTvWindow() && <button type="button" aria-pressed={!tvHasOwnLook} onClick={resetTvLook}><Monitor /> Same as Glint</button>}
      </div>
      <div data-tv-row>
        {jukebox && <button type="button" aria-pressed={jukebox.on} onClick={() => jukebox.turn(!jukebox.on)}><QrCodeIcon /> Jukebox QR: {jukebox.on ? "on" : "off"}</button>}
        <button type="button" aria-pressed={tv.light} onClick={() => setTv({ light: !tv.light })}><Turtle /> For slow devices: {tv.light ? "on" : "off"}</button>
        <button type="button" onClick={() => setTv({ idle: tv.idle === "clock" ? "sleep" : "clock" })}><Moon /> When idle: {tv.idle === "clock" ? "clock" : "black"}</button>
      </div>
      <div data-tv-row>
        {canFill && <button type="button" onClick={() => void document.documentElement.requestFullscreen().catch(() => {})}><Maximize /> Full screen</button>}
        <button type="button" onClick={onClose}>Hide controls</button>
        {onExit && <button type="button" onClick={onExit}><X /> Close</button>}
      </div>
      {notes.map((note) => <p key={note as string} className="tv-note">{note}</p>)}
    </div>
  );
}

/** What's open, from the outside in. Back goes one step out. */
const CLOSED = 0;
const MENU = 1;
const LIBRARY = 2;
const GROUP = 3;
/** Next to the library, one step in from the menu too. */
type Page = "library" | "quiz" | "karaoke";
/** The step that the browser's history is at. */
const stepInHistory = () => Number(window.history.state?.tvMenu ?? CLOSED);

/** What's playing, big enough to see across a room. Works with a remote, a keyboard, touch or nothing at all. */
export function TvScreen({ onExit, jukebox, phones, opensWith }: { /** The page that it opens with, instead of none. */ opensWith?: Page; onExit?: () => void; jukebox?: Jukebox; /** Where phones open the player, to join a game. */ phones?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(opensWith ? LIBRARY : CLOSED);
  const [page, setPage] = useState<Page>(opensWith ?? "library");
  const quiz = open >= LIBRARY && page === "quiz";
  const karaoke = open >= LIBRARY && page === "karaoke";
  /** Everyone looks at the TV, and uses their phones. */
  const together = quiz || karaoke;
  /** A running game asks once more before Back ends it. */
  const mayLeave = useRef(() => true);
  const menu = open !== CLOSED;
  const [mouse, setMouse] = useState(false);
  const track = usePlayerStore((s) => s.track);
  const shownCover = useShownTrack()?.coverUrl;
  const nextCover = usePlayerStore((s) => s.queue[0]?.coverUrl);
  useEffect(() => {
    if (!nextCover) return;
    preloadAlbumVisuals(nextCover);
    void coverReady(nextCover);
  }, [nextCover]);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const tv = useAppStore((s) => s.tv);
  const ambientMotion = useAppStore((s) => s.ambientMotion);
  const backgroundEffect = useAppStore((s) => s.backgroundEffect);
  const reducedMotion = useReducedMotion();
  const lost = useReconnecting();
  const { quietMs, wake } = useQuiet(isPlaying, track?.id);
  // Someone reading the menu isn't gone
  const stage = tvStage({ hasTrack: Boolean(track), isPlaying, quietMs: menu ? 0 : quietMs });
  const kept = useKeepAwake(stage !== "idle" || tv.idle === "clock");

  // A layout that has nothing to show for this song would leave the screen nearly empty
  const { data: lyrics, isLoading } = useLyrics(track, Boolean(track));
  const noLines = !isLoading && !lyrics?.syncedLines.length;
  const noMotion = reducedMotion || !ambientMotion;
  const layout = (tv.layout === "lyrics" && noLines) || (tv.layout === "visualizer" && noMotion) ? "cover" : tv.layout;

  const goIn = useCallback((step: number) => {
    wake();
    setOpen(step);
    // The Back button of phones and Android TV goes back in the history instead of sending a key
    if (isWebPage() && stepInHistory() < step) window.history.pushState({ tvMenu: step }, "");
  }, [wake]);
  const openMenu = useCallback(() => goIn(MENU), [goIn]);
  const enter = (next: Page) => {
    setPage(next);
    goIn(LIBRARY);
  };
  const close = useCallback(() => setOpen(CLOSED), []);
  useEffect(() => {
    if (open === CLOSED) wake();
    // However it closed, its steps in the history go too, or the next Back would do nothing or leave the page
    if (isWebPage() && stepInHistory() > open) window.history.go(open - stepInHistory());
  }, [open, wake]);
  useEffect(() => {
    const onBack = () => {
      if (together && stepInHistory() < LIBRARY && !mayLeave.current()) return window.history.pushState({ tvMenu: LIBRARY }, "");
      setOpen((now) => Math.min(now, stepInHistory()));
    };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, [together]);

  useEffect(() => {
    if (!menu || together) return;
    let timer = 0;
    const wait = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(close, open >= LIBRARY ? LIBRARY_CLOSES_AFTER : MENU_CLOSES_AFTER);
    };
    wait();
    const events = ["keydown", "pointerdown", "pointermove"] as const;
    for (const name of events) window.addEventListener(name, wait);
    return () => {
      window.clearTimeout(timer);
      for (const name of events) window.removeEventListener(name, wait);
    };
  }, [menu, open, together, close]);

  useEffect(() => {
    let timer = 0;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      setMouse(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setMouse(false), MOUSE_HIDES_AFTER);
    };
    window.addEventListener("pointermove", onMove);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", onMove);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const key = tvKey(e);
      if (!key) return;
      // The button that has the focus handles this one
      const rail = [...(root.current?.querySelectorAll<HTMLElement>("[data-tv-rail] button") ?? [])];
      const tab = rail.findIndex((b) => b === document.activeElement);
      if (key === "ok" && menu && tab < 0 && root.current?.contains(document.activeElement)) return;
      // Without anything open, Back leaves the page as usual
      if (key === "back" && !menu && !onExit) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat && !["left", "right", "up", "down"].includes(key)) return;
      wake();
      const { togglePlay, nextTrack, previousTrack } = usePlayerStore.getState();
      // Music would give the answer away, or play over it. Whoever sings may pause.
      if ((quiz && key === "play") || (together && (key === "next" || key === "previous"))) return;
      if (key === "play") return void togglePlay();
      if (key === "next") return void nextTrack();
      if (key === "previous") return void previousTrack();
      if (key === "back" && together && !mayLeave.current()) return;
      if (key === "back") return menu ? setOpen((now) => now - 1) : onExit?.();
      if (!menu) return openMenu();
      // The lists of the library, on the left. Their contents are the rows.
      if (tab >= 0 && key === "up") return rail[tab - 1]?.focus();
      if (tab >= 0 && key === "down") return rail[tab + 1]?.focus();
      if (tab >= 0 && key === "left") return;
      const rows = [...root.current!.querySelectorAll("[data-tv-row]")]
        .filter((row) => row.getClientRects().length > 0)
        .flatMap((row) => inLines([...row.querySelectorAll("button")], (b) => b.offsetTop));
      const row = rows.findIndex((buttons) => buttons.some((b) => b === document.activeElement));
      if (key === "left" && row >= 0 && rows[row][0] === document.activeElement && rail.length > 0) {
        return rail.find((b) => b.getAttribute("aria-pressed") === "true")?.focus();
      }
      const at = row < 0 ? { row: 0, col: 0 } : moveInRows(rows.map((r) => r.length), { row, col: rows[row].findIndex((b) => b === document.activeElement) }, key);
      rows[at.row]?.[at.col]?.focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [menu, quiz, together, onExit, openMenu, wake]);

  return (
    <div
      ref={root}
      className="tv ambient-shell bg-background text-foreground"
      data-mouse={mouse}
      data-light={tv.light}
      onClick={() => (menu ? close() : openMenu())}
    >
      {stage === "idle" ? (
        <Idle clock={tv.idle === "clock"} lost={lost} />
      ) : (
        <>
          <AmbientBackdrop
            coverUrl={shownCover}
            isPlaying={isPlaying}
            light={tv.light}
            effect={layout === "visualizer" && backgroundEffect === "aurora" ? "spectrum" : undefined}
          />
          {!tv.light && <ScreenWeather />}
          <div key={layout} className="widget-switch-anim absolute inset-0">
            <Stage layout={layout} lyricLine={!noLines} jukeboxUrl={stage === "on" ? jukebox?.url : null} />
          </div>
          {lost && <p role="status" className="tv-small absolute left-[5%] top-[5%] flex items-center gap-2"><WifiOff className="h-[1em] w-[1em]" /> Reconnecting…</p>}
        </>
      )}
      <div className="tv-dim" data-on={stage === "dim" && !menu} />
      {open === MENU && <Menu kept={kept} jukebox={jukebox} onChoose={() => enter("library")} onQuiz={() => enter("quiz")} onKaraoke={() => enter("karaoke")} onClose={close} onExit={onExit} />}
      {quiz && <TvQuiz phones={phones && `${phones}/?quiz`} mayLeave={mayLeave} onDone={() => setOpen(MENU)} />}
      {karaoke && <TvKaraoke phones={phones && `${phones}/?karaoke`} mayLeave={mayLeave} onDone={() => setOpen(MENU)} />}
      {open >= LIBRARY && !together && <TvLibrary inGroup={open === GROUP} onGroup={(on) => (on ? goIn(GROUP) : setOpen(LIBRARY))} onDone={close} />}
    </div>
  );
}
