import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { DeskThing } from "@deskthing/client";
import { LyricsFollower, type TimedLine as LyricLine } from "../../src/lib/lyrics/computerLyrics";
import {
  ChevronDown,
  ChevronUp,
  Mic2,
  Minus,
  Palette,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";

type UiStyle =
  | "classic"
  | "glass"
  | "material"
  | "liquid"
  | "hardware"
  | "brutalist"
  | "neumorphic"
  | "hifi"
  | "swiss"
  | "fluent";
type WidgetLayout = "classic-deck" | "split-karaoke" | "pill-player" | "big-art" | "vinyl-card";
type CoverShape = "rounded" | "square" | "squircle" | "circle" | "vinyl";
type AnimationPreset = "expressive" | "smooth" | "minimal";
type IdleIndicator = "ellipsis" | "eq";

interface DeskThingTrack {
  id: string;
  uri: string;
  title: string;
  artist: string;
  album: string;
  coverUrl: string | null;
  durationMs: number;
}

interface GlintDeskThingState {
  connected: boolean;
  statusText: string;
  track: DeskThingTrack | null;
  isPlaying: boolean;
  positionMs: number;
  positionUpdatedAt: number;
  volume: number;
  shuffle: boolean;
  repeat: "off" | "context" | "track";
  lyrics: LyricLine[];
  lyricsOffsetMs: number;
  lowGpuMode: boolean;
  uiStyle: UiStyle;
  widgetLayout: WidgetLayout;
  coverShape: CoverShape;
  pillSingleLyric: boolean;
  animateWidgetLyrics: boolean;
  idleIndicator: IdleIndicator;
  showOnScreenControls: boolean;
  animationPreset: AnimationPreset;
}

const INITIAL_STATE: GlintDeskThingState = {
  connected: false,
  statusText: "Connecting to DeskThing...",
  track: null,
  isPlaying: false,
  positionMs: 0,
  positionUpdatedAt: Date.now(),
  volume: 80,
  shuffle: false,
  repeat: "off",
  lyrics: [],
  lyricsOffsetMs: 0,
  lowGpuMode: true,
  uiStyle: "material",
  widgetLayout: "split-karaoke",
  coverShape: "rounded",
  pillSingleLyric: true,
  animateWidgetLyrics: true,
  idleIndicator: "ellipsis",
  showOnScreenControls: false,
  animationPreset: "expressive",
};

function formatTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

const LOCAL_PREFS_KEY = "glint_deskthing_local_prefs_v1";
const LRC_REGEX = /^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/;
const browserLyricsCache = new Map<string, LyricLine[]>();

function parseLrcText(lrc: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const m = raw.trim().match(LRC_REGEX);
    if (!m) continue;
    const min = Number(m[1]);
    const sec = Number(m[2]);
    const frac = m[3] ?? "0";
    const ms =
      frac.length === 1 ? Number(frac) * 100 : frac.length === 2 ? Number(frac) * 10 : Number(frac.slice(0, 3));
    lines.push({ timeMs: min * 60_000 + sec * 1000 + ms, text: m[4].trim() || "♪" });
  }
  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

async function fetchBrowserLyrics(title: string, artist: string, album: string, durationMs: number): Promise<LyricLine[]> {
  const key = `${title.toLowerCase()}::${artist.toLowerCase()}`;
  const cached = browserLyricsCache.get(key);
  if (cached) return cached;
  try {
    const params = new URLSearchParams({ track_name: title, artist_name: artist });
    if (album) params.set("album_name", album);
    if (durationMs > 0) params.set("duration", String(Math.round(durationMs / 1000)));
    const res = await fetch(`https://lrclib.net/api/get?${params.toString()}`);
    if (res.ok) {
      const data = (await res.json()) as { syncedLyrics?: string };
      if (data?.syncedLyrics) {
        const parsed = parseLrcText(data.syncedLyrics);
        browserLyricsCache.set(key, parsed);
        return parsed;
      }
    }
    const searchRes = await fetch(
      `https://lrclib.net/api/search?q=${encodeURIComponent(`${title} ${artist}`)}`
    );
    if (searchRes.ok) {
      const list = (await searchRes.json()) as Array<{ syncedLyrics?: string }>;
      const match = list.find((item) => Boolean(item.syncedLyrics));
      if (match?.syncedLyrics) {
        const parsed = parseLrcText(match.syncedLyrics);
        browserLyricsCache.set(key, parsed);
        return parsed;
      }
    }
  } catch {
    // ignore offline/network errors
  }
  browserLyricsCache.set(key, []);
  return [];
}

function isStandaloneHttpMode(): boolean {
  return (
    typeof window !== "undefined" &&
    window.location.pathname.startsWith("/deskthing")
  );
}

function loadLocalPrefs(): Partial<GlintDeskThingState> {
  try {
    const raw = localStorage.getItem(LOCAL_PREFS_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Partial<GlintDeskThingState>;
  } catch {
    return {};
  }
}

function saveLocalPrefs(patch: Partial<GlintDeskThingState>) {
  try {
    const merged = { ...loadLocalPrefs(), ...patch };
    localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(merged));
  } catch {
    // ignore
  }
}

function sendHttpControl(request: string, payload?: Record<string, unknown>) {
  const map: Record<string, string> = {
    toggle_play: "toggle_play",
    play: "toggle_play",
    pause: "toggle_play",
    skip_next: "next",
    skip_prev: "previous",
    seek: "seek",
  };
  const action = map[request];
  if (!action) return;
  const body =
    action === "seek" && typeof payload?.position_ms === "number"
      ? { action, positionMs: Math.max(0, Math.floor(payload.position_ms)) }
      : { action };
  void fetch("/api/control", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => {});
}

function sendCmd(request: string, payload?: Record<string, unknown>) {
  if (isStandaloneHttpMode()) {
    sendHttpControl(request, payload);
    return;
  }
  DeskThing.send({
    type: "glint_cmd",
    request,
    payload: payload ?? {},
  } as any);
}

/** Route volume changes through DeskThing's active music/Spotify source */
function sendDeskThingVolume(volume: number) {
  const clamped = Math.max(0, Math.min(100, Math.round(volume)));
  if (isStandaloneHttpMode()) {
    sendHttpControl("set_volume", { volume: clamped });
    return;
  }
  DeskThing.send({
    app: "music",
    type: "set",
    request: "volume",
    payload: clamped,
  } as any);
}

/** Trigger DeskThing's built-in volume shortcut action (volup / voldown) */
function triggerDeskThingVolumeStep(delta: number) {
  if (isStandaloneHttpMode()) return;
  void DeskThing.triggerAction({
    id: delta >= 0 ? "volup" : "voldown",
    value: String(Math.abs(delta)),
    source: "server",
  });
}

function extractAccentRgb(
  dataUrl: string,
  onColor: (hex: string, soft: string, tint: string, fg: string) => void
) {
  const img = new Image();
  img.onload = () => {
    try {
      const c = document.createElement("canvas");
      c.width = 10;
      c.height = 10;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, 10, 10);
      const data = ctx.getImageData(0, 0, 10, 10).data;
      let bestR = 29,
        bestG = 185,
        bestB = 84,
        bestScore = -1;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i],
          g = data[i + 1],
          b = data[i + 2];
        const max = Math.max(r, g, b),
          min = Math.min(r, g, b);
        const sat = max === 0 ? 0 : (max - min) / max;
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        if (lum < 0.18 || lum > 0.88) continue;
        const score = sat * 2 + (1 - Math.abs(lum - 0.55));
        if (score > bestScore) {
          bestScore = score;
          bestR = r;
          bestG = g;
          bestB = b;
        }
      }
      const hex = `#${[bestR, bestG, bestB].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
      const soft = `rgba(${bestR}, ${bestG}, ${bestB}, 0.34)`;
      const tint = `rgba(${bestR}, ${bestG}, ${bestB}, 0.14)`;
      const lum = (0.299 * bestR + 0.587 * bestG + 0.114 * bestB) / 255;
      onColor(hex, soft, tint, lum > 0.58 ? "#0a0c10" : "#f8fafc");
    } catch {
      // ignore
    }
  };
  img.src = dataUrl;
}

export default function App() {
  const [state, setState] = useState<GlintDeskThingState>(() => ({
    ...INITIAL_STATE,
    ...(isStandaloneHttpMode() ? { showOnScreenControls: true, ...loadLocalPrefs() } : {}),
  }));
  const [visualMs, setVisualMs] = useState(0);
  const [trayOpen, setTrayOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [burstKey, setBurstKey] = useState(0);
  const swipeStartYRef = useRef<number | null>(null);
  const swipeFromTopRef = useRef(false);

  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const prevTrackIdRef = useRef<string | null>(null);
  const prevPlayingRef = useRef<boolean>(false);

  useEffect(() => {
    if (prevPlayingRef.current !== state.isPlaying) {
      prevPlayingRef.current = state.isPlaying;
      setBurstKey((k) => k + 1);
    }
  }, [state.isPlaying]);

  useEffect(() => {
    if (isStandaloneHttpMode()) {
      let cancelled = false;
      let lastTrackKey = "";
      let lastRawPos = -1;
      let wasPlaying = false;
      const follower = new LyricsFollower<DeskThingTrack>(
        (track) => fetchBrowserLyrics(track.title, track.artist, track.album, track.durationMs),
        (lyrics) => {
          if (!cancelled) setState((prev) => ({ ...prev, lyrics }));
        }
      );

      const pollHttp = async () => {
        try {
          const res = await fetch("/api/state");
          // This device was removed in Glint, so show the page to pair it again
          if (res.status === 401) window.location.reload();
          if (!res.ok || cancelled) return;
          const data = (await res.json()) as {
            media?: {
              active?: boolean;
              sourceApp?: string;
              title?: string;
              artist?: string;
              album?: string;
              coverDataUrl?: string | null;
              isPlaying?: boolean;
              positionMs?: number;
              durationMs?: number;
            };
            lyricsVersion?: number;
          };
          const m = data.media;
          if (!m || !m.active || !m.title) {
            setState((prev) => ({
              ...prev,
              connected: true,
              statusText: "Waiting for playback...",
              track: null,
              isPlaying: false,
            }));
            return;
          }

          const trackKey = `${m.title}::${m.artist ?? ""}::${m.album ?? ""}`;
          const trackChanged = trackKey !== lastTrackKey;
          const rawPos = Number(m.positionMs ?? 0);
          const playing = Boolean(m.isPlaying);
          const rawPosUnchanged = !trackChanged && rawPos === lastRawPos;
          lastTrackKey = trackKey;
          lastRawPos = rawPos;

          const nextTrack: DeskThingTrack = {
            id: trackKey,
            uri: "",
            title: m.title,
            artist: m.artist || "Unknown Artist",
            album: m.album || "",
            coverUrl: m.coverDataUrl ?? null,
            durationMs: Number(m.durationMs ?? 180_000),
          };

          setState((prev) => ({
            ...prev,
            connected: true,
            statusText: m.sourceApp || "System Media",
            track: nextTrack,
            isPlaying: playing,
            ...(trackChanged || !rawPosUnchanged || !playing || !wasPlaying
              ? { positionMs: rawPos, positionUpdatedAt: Date.now() }
              : {}),
          }));

          if (trackChanged || !rawPosUnchanged || !playing || !wasPlaying) {
            setVisualMs(rawPos);
          }
          wasPlaying = playing;

          await follower.update(nextTrack, "", data.lyricsVersion);
        } catch {
          // retry next tick
        }
      };

      void pollHttp();
      const id = window.setInterval(() => void pollHttp(), 550);
      return () => {
        cancelled = true;
        window.clearInterval(id);
      };
    }

    const offState = DeskThing.on("glint_state" as any, (msg: any) => {
      const payload = (msg?.payload ?? msg) as Partial<GlintDeskThingState> | undefined;
      if (!payload || typeof payload !== "object") return;
      setState((prev) => ({ ...prev, ...payload }));
      const elapsed = payload.isPlaying
        ? Math.max(0, Math.min(1500, Date.now() - (payload.positionUpdatedAt || Date.now())))
        : 0;
      setVisualMs(
        Math.min(payload.track?.durationMs ?? 600_000, (payload.positionMs ?? 0) + elapsed)
      );
    });
    const offMusic = DeskThing.on("music" as any, (msg: any) => {
      const song = msg?.payload ?? msg;
      if (typeof song?.volume === "number" && Number.isFinite(song.volume)) {
        setState((prev) => ({ ...prev, volume: Math.max(0, Math.min(100, Math.round(song.volume))) }));
      }
    });
    sendCmd("sync");
    return () => {
      if (typeof offState === "function") offState();
      if (typeof offMusic === "function") offMusic();
    };
  }, []);

  useEffect(() => {
    const cover = state.track?.coverUrl;
    if (!cover) return;
    extractAccentRgb(cover, (hex, soft, tint, fg) => {
      const root = document.documentElement;
      root.style.setProperty("--accent", hex);
      root.style.setProperty("--accent-soft", soft);
      root.style.setProperty("--accent-tint", tint);
      root.style.setProperty("--accent-fg", fg);
    });
  }, [state.track?.coverUrl]);

  useEffect(() => {
    if (!state.isPlaying || !state.track) return;
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.max(0, Math.min(400, now - last));
      last = now;
      setVisualMs((prev) => Math.min(state.track?.durationMs ?? 600_000, prev + dt));
    }, 120);
    return () => window.clearInterval(id);
  }, [state.isPlaying, state.track?.id, state.track?.durationMs]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        sendCmd("toggle_play");
      } else if (e.key === "ArrowRight") {
        sendCmd("skip_next");
      } else if (e.key === "ArrowLeft") {
        sendCmd("skip_prev");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const currentLyricMs = visualMs + state.lyricsOffsetMs;
  const activeLyricIndex = useMemo(() => {
    if (state.lyrics.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < state.lyrics.length; i++) {
      if (state.lyrics[i].timeMs <= currentLyricMs) idx = i;
      else break;
    }
    return idx;
  }, [state.lyrics, currentLyricMs]);

  const currentLyricText = activeLyricIndex >= 0 ? state.lyrics[activeLyricIndex]?.text ?? "" : "";

  const renderSingleLyricContent = (alignLeft = false) => {
    const cleanText = currentLyricText.trim();
    if (!cleanText || cleanText === "♪") {
      if (state.idleIndicator === "eq") {
        return (
          <div className="dt-eq-bars" aria-label="Equalizer">
            {[0, 140, 280, 90, 210].map((delay, i) => (
              <span
                key={i}
                className="dt-eq-bar"
                data-playing={state.isPlaying ? "true" : "false"}
                style={{ animationDelay: `${delay}ms` }}
              />
            ))}
          </div>
        );
      }
      return (
        <div className="dt-dots" aria-label="Instrumental">
          <span />
          <span />
          <span />
        </div>
      );
    }
    if (!state.animateWidgetLyrics) {
      return (
        <span key={cleanText} className="dt-lyric-in" style={{ display: "inline-block" }}>
          {cleanText}
        </span>
      );
    }
    const line = state.lyrics[activeLyricIndex];
    const nextTime =
      activeLyricIndex + 1 < state.lyrics.length
        ? state.lyrics[activeLyricIndex + 1].timeMs
        : state.track?.durationMs ?? line.timeMs + 5000;
    const span = Math.max(500, Math.min(nextTime - line.timeMs, 8000));
    const lineProgress = Math.max(0, Math.min(1, (currentLyricMs - line.timeMs) / span));
    const words = cleanText.split(" ");
    const activeWordIdx = Math.min(words.length - 1, Math.floor(lineProgress * words.length));

    return (
      <span
        key={line.timeMs}
        className="dt-lyric-in dt-lyric-words"
        style={{ justifyContent: alignLeft ? "flex-start" : "center" }}
      >
        {words.map((word, wIdx) => (
          <span
            key={wIdx}
            className="dt-word"
            data-state={wIdx < activeWordIdx ? "past" : wIdx === activeWordIdx ? "current" : "future"}
          >
            {word}
          </span>
        ))}
      </span>
    );
  };

  useEffect(() => {
    const trackChanged = prevTrackIdRef.current !== (state.track?.id ?? null);
    prevTrackIdRef.current = state.track?.id ?? null;
    if (activeLyricIndex >= 0 && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({
        behavior: trackChanged ? "auto" : "smooth",
        block: "center",
      });
    }
  }, [activeLyricIndex, state.track?.id]);

  const setPref = (patch: Partial<GlintDeskThingState>) => {
    setState((prev) => ({ ...prev, ...patch }));
    if (isStandaloneHttpMode()) {
      saveLocalPrefs(patch);
      return;
    }
    sendCmd("set_pref", patch as Record<string, unknown>);
  };

  const volNorm = Math.max(0, Math.min(1, state.volume / 100));
  const bgOpacity = state.isPlaying ? 0.5 + volNorm * 0.5 : 0.35;
  const bgScale = state.isPlaying ? 0.96 + volNorm * 0.1 : 0.94;
  const durationMs = state.track?.durationMs || 100;
  const progressPct = Math.min(100, Math.max(0, (visualMs / durationMs) * 100));
  const effectiveShape: CoverShape = state.widgetLayout === "vinyl-card" ? "vinyl" : state.coverShape;

  const cycleRepeat = () => {
    const next = state.repeat === "off" ? "context" : state.repeat === "context" ? "track" : "off";
    sendCmd("set_repeat", { mode: next });
  };

  const renderArtwork = (sizeMod = "") => (
    <div
      className={`dt-art ${sizeMod} dt-shape-${effectiveShape}`}
      data-playing={state.isPlaying ? "true" : "false"}
      style={
        effectiveShape === "vinyl"
          ? { animationPlayState: state.isPlaying ? "running" : "paused" }
          : undefined
      }
    >
      {state.track?.coverUrl ? <img src={state.track.coverUrl} alt="" /> : <span>♪</span>}
      {effectiveShape === "vinyl" && <span className="dt-vinyl-hole" />}
    </div>
  );

  const renderTimeline = () => (
    <div className="dt-timeline">
      <div className="dt-range-wrap">
        <input
          type="range"
          min={0}
          max={durationMs}
          step={1000}
          value={Math.min(visualMs, durationMs)}
          className="dt-range"
          style={{ "--pct": `${progressPct.toFixed(2)}%` } as CSSProperties}
          onChange={(e) => {
            const pos = Number(e.target.value);
            setVisualMs(pos);
            sendCmd("seek", { position_ms: pos });
          }}
        />
      </div>
      <div className="dt-times">
        <span>{formatTime(visualMs)}</span>
        <span>{formatTime(state.track?.durationMs ?? 0)}</span>
      </div>
    </div>
  );

  const renderControls = (compact = false) => (
    <div className={`dt-controls ${compact ? "dt-controls-compact" : ""}`}>
      <button
        type="button"
        className={`dt-btn dt-btn-sm ${state.shuffle ? "active" : ""}`}
        onClick={() => sendCmd("set_shuffle", { enabled: !state.shuffle })}
      >
        <Shuffle size={15} />
      </button>
      <button
        type="button"
        className={`dt-btn ${compact ? "dt-btn-md-compact" : "dt-btn-md"}`}
        onClick={() => sendCmd("skip_prev")}
      >
        <SkipBack size={compact ? 17 : 20} />
      </button>
      <div className="dt-play-wrap">
        {burstKey > 0 && state.isPlaying && <span key={burstKey} className="dt-burst-ring" />}
        <button
          type="button"
          className={`dt-btn dt-btn-play ${compact ? "dt-btn-play-compact" : ""}`}
          data-playing={state.isPlaying ? "true" : "false"}
          onClick={() => sendCmd("toggle_play")}
        >
          {state.isPlaying ? (
            <Pause size={compact ? 20 : 24} fill="currentColor" />
          ) : (
            <Play size={compact ? 20 : 24} fill="currentColor" />
          )}
        </button>
      </div>
      <button
        type="button"
        className={`dt-btn ${compact ? "dt-btn-md-compact" : "dt-btn-md"}`}
        onClick={() => sendCmd("skip_next")}
      >
        <SkipForward size={compact ? 17 : 20} />
      </button>
      <button
        type="button"
        className={`dt-btn dt-btn-sm ${state.repeat !== "off" ? "active" : ""}`}
        onClick={cycleRepeat}
      >
        {state.repeat === "track" ? <Repeat1 size={15} /> : <Repeat size={15} />}
      </button>
    </div>
  );

  const handleSwipeStart = (clientY: number) => {
    swipeStartYRef.current = clientY;
    swipeFromTopRef.current = clientY <= 96 || trayOpen;
  };

  const handleSwipeEnd = (clientY: number) => {
    const startY = swipeStartYRef.current;
    swipeStartYRef.current = null;
    if (startY === null || !swipeFromTopRef.current) return;
    const dy = clientY - startY;
    if (!trayOpen && dy >= 36) {
      setTrayOpen(true);
    } else if (trayOpen && dy <= -32) {
      setTrayOpen(false);
    }
  };

  const adjustVolumeBy = (delta: number) => {
    const next = Math.max(0, Math.min(100, state.volume + delta));
    setState((s) => ({ ...s, volume: next }));
    if (!isStandaloneHttpMode()) {
      triggerDeskThingVolumeStep(delta);
    } else {
      sendDeskThingVolume(next);
    }
  };

  return (
    <div
      className="dt-root"
      data-style={state.uiStyle}
      data-low-gpu={state.lowGpuMode ? "true" : "false"}
      data-motion={state.animationPreset}
      onTouchStart={(e) => {
        if (e.touches[0]) handleSwipeStart(e.touches[0].clientY);
      }}
      onTouchEnd={(e) => {
        if (e.changedTouches[0]) handleSwipeEnd(e.changedTouches[0].clientY);
      }}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse") handleSwipeStart(e.clientY);
      }}
      onPointerUp={(e) => {
        if (e.pointerType === "mouse") handleSwipeEnd(e.clientY);
      }}
    >
      {/* Ambient Background */}
      <div
        className="dt-bg"
        style={{
          opacity: bgOpacity,
          transform: `translate3d(0, 0, 0) scale(${bgScale.toFixed(3)})`,
        }}
      >
        <div
          className="dt-orb dt-orb-a"
          style={{ animationPlayState: state.isPlaying ? "running" : "paused" }}
        />
        <div
          className="dt-orb dt-orb-b"
          style={{ animationPlayState: state.isPlaying ? "running" : "paused" }}
        />
        <div className="dt-bg-vignette" />
      </div>

      {/* Subtle Edge Handle (tap or swipe down from top to reveal quick controls) */}
      <button
        type="button"
        aria-label={trayOpen ? "Hide controls" : "Show controls"}
        className={`dt-edge-handle ${trayOpen ? "open" : ""}`}
        onClick={() => setTrayOpen((v) => !v)}
      >
        {trayOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>

      {/* Native-style Pull-Down Quick Controls Tray */}
      {trayOpen && (
        <div className="dt-tray-backdrop" onClick={() => setTrayOpen(false)} />
      )}
      <div className={`dt-panel dt-tray ${trayOpen ? "open" : ""}`}>
        <div className="dt-tray-status">
          <span className="dt-dot" />
          <span>{state.statusText}</span>
        </div>

        <div className="dt-tray-volume">
          <button
            type="button"
            className="dt-btn dt-btn-sm"
            aria-label="Mute or unmute"
            onClick={() => {
              const next = state.volume === 0 ? 50 : 0;
              setState((s) => ({ ...s, volume: next }));
              sendDeskThingVolume(next);
            }}
          >
            {state.volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
          <button
            type="button"
            className="dt-btn dt-btn-sm"
            aria-label="Volume down"
            onClick={() => adjustVolumeBy(-5)}
          >
            <Minus size={14} />
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={state.volume}
            className="dt-range dt-tray-slider"
            style={{ "--pct": `${state.volume}%` } as CSSProperties}
            onChange={(e) => {
              const v = Number(e.target.value);
              setState((s) => ({ ...s, volume: v }));
              sendDeskThingVolume(v);
            }}
          />
          <button
            type="button"
            className="dt-btn dt-btn-sm"
            aria-label="Volume up"
            onClick={() => adjustVolumeBy(5)}
          >
            <Plus size={14} />
          </button>
          <span className="dt-tray-vol-pct">{state.volume}%</span>
        </div>

        <div className="dt-tray-actions">
          <button
            type="button"
            className="dt-chip active"
            onClick={() => {
              setTrayOpen(false);
              setCustomizeOpen(true);
            }}
          >
            <Palette size={13} />
            <span>Theme &amp; Widget</span>
          </button>
        </div>
      </div>

      {/* Widget Layouts */}
      {state.widgetLayout === "classic-deck" ? (
        <div className="dt-main-center">
          <div className="dt-panel dt-classic-deck">
            {renderArtwork("dt-art-classic")}
            <div className="dt-classic-right">
              <div className="dt-classic-badge">{state.statusText}</div>
              <div className="dt-titles">
                <div className="dt-title dt-title-classic">
                  {state.track?.title ?? "Waiting for media..."}
                </div>
                <div className="dt-artist dt-artist-classic">
                  {state.track?.artist ?? "Play a track on your PC"}
                </div>
              </div>

              {state.pillSingleLyric && (
                <div className="dt-classic-lyric">
                  {renderSingleLyricContent(true)}
                </div>
              )}

              {renderTimeline()}

              {state.showOnScreenControls && (
                <div className="dt-classic-controls">
                  <button
                    type="button"
                    className="dt-btn dt-btn-classic"
                    onClick={() => sendCmd("skip_prev")}
                  >
                    <SkipBack size={20} />
                  </button>
                  <div className="dt-play-wrap">
                    {burstKey > 0 && state.isPlaying && <span key={burstKey} className="dt-burst-ring" />}
                    <button
                      type="button"
                      className="dt-btn dt-btn-play dt-btn-play-classic"
                      data-playing={state.isPlaying ? "true" : "false"}
                      onClick={() => sendCmd("toggle_play")}
                    >
                      {state.isPlaying ? (
                        <Pause size={26} fill="currentColor" />
                      ) : (
                        <Play size={26} fill="currentColor" />
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    className="dt-btn dt-btn-classic"
                    onClick={() => sendCmd("skip_next")}
                  >
                    <SkipForward size={20} />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : state.widgetLayout === "pill-player" ? (
        <div className="dt-main-center">
          <div className="dt-panel dt-pill-widget">
            {renderArtwork("dt-art-pill")}
            <div className="dt-pill-body">
              <div className="dt-pill-top">
                <div className="dt-titles">
                  <div className="dt-title">{state.track?.title ?? "Waiting for media..."}</div>
                  <div className="dt-artist">{state.track?.artist ?? "Play any track on your PC"}</div>
                </div>
                {state.showOnScreenControls && renderControls(true)}
              </div>
              {renderTimeline()}
            </div>
          </div>

          {state.pillSingleLyric && (
            <div className="dt-panel dt-single-lyric-pill">
              {renderSingleLyricContent()}
            </div>
          )}
        </div>
      ) : state.widgetLayout === "big-art" || state.widgetLayout === "vinyl-card" ? (
        <div className="dt-main-center">
          <div className="dt-panel dt-big-card">
            {renderArtwork("dt-art-big")}
            <div className="dt-big-right">
              <div className="dt-titles">
                <div className="dt-title dt-title-lg">
                  {state.track?.title ?? "Waiting for media..."}
                </div>
                <div className="dt-artist">{state.track?.artist ?? "Play any track on your PC"}</div>
                {state.track?.album && <div className="dt-album">{state.track.album}</div>}
              </div>

              {state.pillSingleLyric && (
                <div
                  style={{
                    marginTop: "12px",
                    fontSize: "14px",
                    fontWeight: 700,
                    lineHeight: 1.38,
                    padding: "4px 2px",
                  }}
                >
                  {renderSingleLyricContent(true)}
                </div>
              )}

              <div className="dt-bottom-stack">
                {renderTimeline()}
                {state.showOnScreenControls && renderControls(false)}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="dt-main">
          <div className="dt-panel dt-player">
            <div className="dt-meta-row">
              {renderArtwork()}
              <div className="dt-titles">
                <div className="dt-title">{state.track?.title ?? "Waiting for media..."}</div>
                <div className="dt-artist">{state.track?.artist ?? "Play any track on your PC"}</div>
                {state.track?.album && <div className="dt-album">{state.track.album}</div>}
              </div>
            </div>

            <div className="dt-bottom-stack">
              {renderTimeline()}
              {state.showOnScreenControls && renderControls(false)}
            </div>
          </div>

          <div className="dt-panel dt-lyrics">
            {state.lyrics.length === 0 ? (
              <div className="dt-lyrics-empty">
                <Mic2 size={28} opacity={0.45} />
                <div>
                  {state.track
                    ? `No synced lyrics for "${state.track.title}"`
                    : "Play a song to see live karaoke lyrics"}
                </div>
              </div>
            ) : (
              state.lyrics.map((line, idx) => {
                const isActive = idx === activeLyricIndex;
                const nextTime =
                  idx + 1 < state.lyrics.length
                    ? state.lyrics[idx + 1].timeMs
                    : state.track?.durationMs ?? line.timeMs + 5000;
                const span = Math.max(500, Math.min(nextTime - line.timeMs, 8000));
                const lineProgress = isActive
                  ? Math.max(0, Math.min(1, (currentLyricMs - line.timeMs) / span))
                  : 0;
                const words = line.text.split(" ");
                const activeWordIdx = isActive
                  ? Math.min(words.length - 1, Math.floor(lineProgress * words.length))
                  : -1;

                return (
                  <button
                    key={`${line.timeMs}-${idx}`}
                    ref={(el) => {
                      if (isActive) activeLineRef.current = el;
                    }}
                    type="button"
                    className="dt-lyric-line"
                    data-active={isActive ? "true" : "false"}
                    onClick={() => {
                      setVisualMs(line.timeMs);
                      sendCmd("seek", { position_ms: line.timeMs });
                    }}
                  >
                    {isActive ? (
                      <span className="dt-lyric-words">
                        {words.map((word, wIdx) => (
                          <span
                            key={wIdx}
                            className="dt-word"
                            data-state={
                              wIdx < activeWordIdx
                                ? "past"
                                : wIdx === activeWordIdx
                                ? "current"
                                : "future"
                            }
                          >
                            {word}
                          </span>
                        ))}
                      </span>
                    ) : (
                      line.text
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* On-Device Theme & Widget Customizer */}
      {customizeOpen && (
        <div className="dt-modal-backdrop" onClick={() => setCustomizeOpen(false)}>
          <div className="dt-panel dt-modal" onClick={(e) => e.stopPropagation()}>
            <div className="dt-modal-head">
              <span>Customize Theme &amp; Widget</span>
              <button
                type="button"
                className="dt-btn dt-btn-sm"
                onClick={() => setCustomizeOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div>
              <div className="dt-opt-label">Theme</div>
              <div className="dt-opt-row">
                {(
                  [
                    { id: "classic", label: "Classic" },
                    { id: "material", label: "Material" },
                    { id: "glass", label: "Glass" },
                    { id: "liquid", label: "Liquid" },
                    { id: "hardware", label: "Hardware" },
                    { id: "brutalist", label: "Brutalist" },
                    { id: "neumorphic", label: "Soft UI" },
                    { id: "hifi", label: "Hi-Fi" },
                    { id: "swiss", label: "Swiss" },
                    { id: "fluent", label: "Fluent" },
                  ] as { id: UiStyle; label: string }[]
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`dt-chip ${state.uiStyle === t.id ? "active" : ""}`}
                    onClick={() => setPref({ uiStyle: t.id })}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="dt-opt-label">Widget Style</div>
              <div className="dt-opt-row">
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
                    className={`dt-chip ${state.widgetLayout === w.id ? "active" : ""}`}
                    onClick={() => setPref({ widgetLayout: w.id })}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="dt-opt-label">Album Cover Shape</div>
              <div className="dt-opt-row">
                {(["rounded", "square", "squircle", "circle", "vinyl"] as CoverShape[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={`dt-chip ${state.coverShape === s ? "active" : ""}`}
                    style={{ textTransform: "capitalize" }}
                    onClick={() => setPref({ coverShape: s })}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
              <div>
                <div className="dt-opt-label">Animations</div>
                <div className="dt-opt-row">
                  {(["expressive", "smooth", "minimal"] as AnimationPreset[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      className={`dt-chip ${state.animationPreset === p ? "active" : ""}`}
                      style={{ textTransform: "capitalize" }}
                      onClick={() => setPref({ animationPreset: p })}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div className="dt-opt-row">
                <button
                  type="button"
                  className={`dt-chip ${state.pillSingleLyric ? "active" : ""}`}
                  onClick={() => setPref({ pillSingleLyric: !state.pillSingleLyric })}
                >
                  Pill Lyric: {state.pillSingleLyric ? "On" : "Off"}
                </button>
                <button
                  type="button"
                  className={`dt-chip ${state.animateWidgetLyrics ? "active" : ""}`}
                  onClick={() => setPref({ animateWidgetLyrics: !state.animateWidgetLyrics })}
                >
                  Animate Lyrics: {state.animateWidgetLyrics ? "On" : "Off"}
                </button>
                <button
                  type="button"
                  className="dt-chip active"
                  onClick={() =>
                    setPref({ idleIndicator: state.idleIndicator === "ellipsis" ? "eq" : "ellipsis" })
                  }
                >
                  Idle: {state.idleIndicator === "ellipsis" ? "•••" : "EQ"}
                </button>
                <button
                  type="button"
                  className={`dt-chip ${state.showOnScreenControls ? "active" : ""}`}
                  onClick={() => setPref({ showOnScreenControls: !state.showOnScreenControls })}
                >
                  Controls: {state.showOnScreenControls ? "On" : "Off"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
