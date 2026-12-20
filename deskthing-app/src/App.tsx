import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { DeskThing } from "@deskthing/client";
import {
  Mic2,
  Palette,
  Pause,
  Play,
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
  | "glass"
  | "material"
  | "liquid"
  | "hardware"
  | "brutalist"
  | "neumorphic"
  | "hifi"
  | "swiss"
  | "fluent";
type WidgetLayout = "split-karaoke" | "pill-player" | "big-art" | "vinyl-card";
type CoverShape = "rounded" | "square" | "squircle" | "circle" | "vinyl";
type AnimationPreset = "expressive" | "smooth" | "minimal";
type IdleIndicator = "ellipsis" | "eq";

interface LyricLine {
  timeMs: number;
  text: string;
}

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

function sendCmd(request: string, payload?: Record<string, unknown>) {
  DeskThing.send({
    type: "glint_cmd",
    request,
    payload: payload ?? {},
  } as any);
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
  const [state, setState] = useState<GlintDeskThingState>(INITIAL_STATE);
  const [visualMs, setVisualMs] = useState(0);
  const [showVolume, setShowVolume] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [burstKey, setBurstKey] = useState(0);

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
    const off = DeskThing.on("glint_state" as any, (msg: any) => {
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
    sendCmd("sync");
    return () => {
      if (typeof off === "function") off();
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

  return (
    <div
      className="dt-root"
      data-style={state.uiStyle}
      data-low-gpu={state.lowGpuMode ? "true" : "false"}
      data-motion={state.animationPreset}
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

      {/* Top Bar */}
      <div className="dt-topbar">
        <div className="dt-pill">
          <span className="dt-dot" />
          <span>{state.statusText}</span>
        </div>

        <div className="dt-top-actions">
          {state.showOnScreenControls && showVolume && (
            <div className="dt-vol-pill">
              <input
                type="range"
                min={0}
                max={100}
                value={state.volume}
                className="dt-range"
                style={{ "--pct": `${state.volume}%` } as CSSProperties}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setState((s) => ({ ...s, volume: v }));
                  sendCmd("set_volume", { volume: v });
                }}
              />
            </div>
          )}
          {state.showOnScreenControls && (
            <button
              type="button"
              className={`dt-pill ${showVolume ? "dt-pill-active" : ""}`}
              onClick={() => setShowVolume((v) => !v)}
            >
              {state.volume === 0 ? <VolumeX size={13} /> : <Volume2 size={13} />}
              <span>{state.volume}%</span>
            </button>
          )}
          <button
            type="button"
            className={`dt-pill ${customizeOpen ? "dt-pill-active" : ""}`}
            onClick={() => setCustomizeOpen((v) => !v)}
          >
            <Palette size={13} />
            <span>Theme</span>
          </button>
        </div>
      </div>

      {/* Widget Layouts */}
      {state.widgetLayout === "pill-player" ? (
        <div className="dt-main-center">
          <div className="dt-panel dt-pill-widget">
            {renderArtwork("dt-art-pill")}
            <div className="dt-pill-body">
              <div className="dt-pill-top">
                <div className="dt-titles">
                  <div className="dt-title">{state.track?.title ?? "Waiting for Soloist..."}</div>
                  <div className="dt-artist">{state.track?.artist ?? "Play Spotify on your PC"}</div>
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
                  {state.track?.title ?? "Waiting for Soloist..."}
                </div>
                <div className="dt-artist">{state.track?.artist ?? "Play Spotify on your PC"}</div>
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
                <div className="dt-title">{state.track?.title ?? "Waiting for Soloist..."}</div>
                <div className="dt-artist">{state.track?.artist ?? "Play Spotify on your PC"}</div>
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
