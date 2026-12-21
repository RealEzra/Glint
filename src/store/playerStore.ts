import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { isTauriRuntime } from "@/lib/runtime";
import {
  SoloistClient,
  type SoloistConnectionStatus,
  type SoloistParsedTrack,
} from "@/lib/soloist/soloistClient";

export interface NativeMediaState {
  active: boolean;
  sourceApp: string;
  title: string;
  artist: string;
  album: string;
  coverDataUrl: string | null;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
}

export interface CompanionTrack {
  id: string;
  uri?: string;
  queueSource?: string;
  title: string;
  artist: string;
  album: string;
  coverUrl: string | null;
  durationMs: number;
  spotifySearchUrl: string;
}

export function normalizeSpotifyTrackUri(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^spotify:track:[A-Za-z0-9]{10,}$/.test(trimmed)) return trimmed;
  const urlMatch = trimmed.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{10,})/);
  if (urlMatch) return `spotify:track:${urlMatch[1]}`;
  return null;
}

export type RepeatMode = "off" | "context" | "track";

function makeTrackId(title: string, artist: string): string {
  return `${title.toLowerCase().trim()}::${artist.toLowerCase().trim()}`;
}

function formatSourceApp(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "System Media";
  const lower = trimmed.toLowerCase();
  if (lower.includes("spotify")) return "Spotify";
  if (lower.includes("tidal")) return "TIDAL";
  if (lower.includes("vlc")) return "VLC";
  if (
    lower.includes("zunemusic") ||
    lower.includes("windowsmediaplayer") ||
    lower.includes("wmplayer") ||
    lower.includes("microsoft.mediaplayer")
  ) {
    return "Media Player";
  }
  if (lower.includes("applemusic") || lower.includes("itunes") || lower.includes("apple")) {
    return "Apple Music";
  }
  if (lower.includes("youtubemusic") || lower.includes("ytmusic")) return "YouTube Music";
  if (lower.includes("foobar2000")) return "foobar2000";
  if (lower.includes("musicbee")) return "MusicBee";
  if (lower.includes("qobuz")) return "Qobuz";
  if (lower.includes("deezer")) return "Deezer";
  if (lower.includes("amazonmusic") || lower.includes("amazon music")) return "Amazon Music";
  if (lower.includes("soundcloud")) return "SoundCloud";
  if (lower.includes("plexamp")) return "Plexamp";
  if (lower.includes("cider")) return "Cider";
  if (lower.includes("brave")) return "Brave";
  if (lower.includes("chrome") || lower.includes("chromium")) return "Chrome";
  if (lower.includes("msedge") || lower === "edge") return "Edge";
  if (lower.includes("firefox")) return "Firefox";
  if (lower.includes("opera")) return "Opera";
  if (lower.includes("vivaldi")) return "Vivaldi";

  const base = trimmed.split(/[\\/!]/).pop() ?? trimmed;
  const noUwp = base.split("_")[0] ?? base;
  const noExe = noUwp.replace(/\.exe$/i, "");
  const cleaned = noExe.replace(/[._-]+/g, " ").trim();
  return cleaned || "System Media";
}

function toCompanionTrack(t: SoloistParsedTrack): CompanionTrack {
  const spotifyUrl = t.uri.startsWith("spotify:track:")
    ? `https://open.spotify.com/track/${t.uri.split(":")[2]}`
    : `https://open.spotify.com/search/${encodeURIComponent(`${t.title} ${t.artist}`)}`;
  return {
    id: t.id,
    uri: t.uri || undefined,
    queueSource: t.queueSource,
    title: t.title,
    artist: t.artist,
    album: t.album,
    coverUrl: t.coverUrl,
    durationMs: t.durationMs,
    spotifySearchUrl: spotifyUrl,
  };
}

// Public Spotify oEmbed fallback for cover art when Soloist sends sparse decorations
const oembedCoverCache = new Map<string, string | null>();
async function fetchSpotifyOembedCover(spotifyUrl: string): Promise<string | null> {
  if (!spotifyUrl.startsWith("https://open.spotify.com/track/")) return null;
  if (oembedCoverCache.has(spotifyUrl)) return oembedCoverCache.get(spotifyUrl) ?? null;
  try {
    const res = await fetch(
      `https://open.spotify.com/oembed?url=${encodeURIComponent(spotifyUrl)}`
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { thumbnail_url?: string };
    const url = typeof data.thumbnail_url === "string" ? data.thumbnail_url : null;
    oembedCoverCache.set(spotifyUrl, url);
    return url;
  } catch {
    return null;
  }
}

let activeSoloist: SoloistClient | null = null;
let lastVolumeSentAt = 0;
let volumeIgnoreEchoUntil = 0;
let volumePendingTimer = 0;
let lastNativeTrackId = "";
let lastNativeRawPosMs = -1;

interface PlayerStore {
  track: CompanionTrack | null;
  queue: CompanionTrack[];
  previousTracks: CompanionTrack[];
  isPlaying: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  progressMs: number;
  progressUpdatedAt: number;
  authoritativeSyncAt: number;
  volumePercent: number;
  previousVolume: number;
  sourceLabel: string;
  isNativeBridge: boolean;
  serverPort: number;
  soloistStatus: SoloistConnectionStatus;
  soloistError: string | null;
  currentLyric: string;
  nextLyric: string;
  actionError: string | null;

  clearActionError: () => void;
  startNativeWatcher: () => () => void;
  connectSoloist: (wsUrl: string) => void;
  disconnectSoloist: () => void;
  syncNativeSession: () => Promise<void>;
  setLiveLyrics: (current: string, next: string) => void;
  loadPreviewTrack: (
    title: string,
    artist: string,
    album?: string,
    coverUrl?: string,
    durationMs?: number
  ) => void;
  tickProgress: () => void;
  setVolumePreview: (volumePercent: number) => void;
  setProgressPreview: (positionMs: number) => void;
  toggleMute: () => void;

  togglePlay: () => Promise<void>;
  nextTrack: () => Promise<void>;
  previousTrack: () => Promise<void>;
  seek: (positionMs: number) => Promise<void>;
  setVolume: (volumePercent: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  refreshQueue: () => void;
  addToQueue: (uriOrUrl: string) => { ok: boolean; error?: string };
  playTrackUri: (uri: string) => void;
}

const NEXT_REPEAT: Record<RepeatMode, RepeatMode> = {
  off: "context",
  context: "track",
  track: "off",
};

export const usePlayerStore = create<PlayerStore>((set, get) => {
  const pushSoloistStateToRustServer = () => {
    if (!isTauriRuntime()) return;
    const s = get();
    const t = s.track;
    invoke("sync_overlay_media", {
      media: {
        active: Boolean(t),
        sourceApp: s.sourceLabel,
        title: t?.title ?? "",
        artist: t?.artist ?? "",
        album: t?.album ?? "",
        coverDataUrl: t?.coverUrl ?? null,
        isPlaying: s.isPlaying,
        positionMs: Math.floor(s.progressMs),
        durationMs: Math.floor(t?.durationMs ?? 0),
      },
    }).catch(() => {});
  };

  const applyNativeState = (native: NativeMediaState) => {
    // When Spotify Soloist is actively connected and providing a track, prefer Soloist
    if (get().soloistStatus === "connected" && get().track) return;

    if (!native.active || !native.title) {
      set({ track: null, isPlaying: false, sourceLabel: "Waiting for media..." });
      return;
    }

    const track: CompanionTrack = {
      id: makeTrackId(native.title, native.artist),
      title: native.title,
      artist: native.artist || "Unknown Artist",
      album: native.album || "",
      coverUrl: native.coverDataUrl,
      durationMs: native.durationMs || 180_000,
      spotifySearchUrl: `https://open.spotify.com/search/${encodeURIComponent(
        `${native.title} ${native.artist}`
      )}`,
    };

    const prev = get();
    const sameTrack = prev.track?.id === track.id && lastNativeTrackId === track.id;
    const rawPosUnchanged = sameTrack && native.positionMs === lastNativeRawPosMs;
    lastNativeTrackId = track.id;
    lastNativeRawPosMs = native.positionMs;

    // Windows SMTC often keeps reporting a stale timeline position while playing;
    // avoid resetting progressMs when the raw position hasn't changed so lyrics never loop/snap back.
    if (sameTrack && rawPosUnchanged && native.isPlaying && prev.isPlaying) {
      set({
        track: {
          ...track,
          coverUrl: track.coverUrl ?? prev.track?.coverUrl ?? null,
        },
        sourceLabel: formatSourceApp(native.sourceApp),
      });
      return;
    }

    const now = Date.now();
    set({
      track,
      isPlaying: native.isPlaying,
      progressMs: native.positionMs,
      progressUpdatedAt: now,
      authoritativeSyncAt: now,
      sourceLabel: formatSourceApp(native.sourceApp),
    });
  };

  return {
    track: null,
    queue: [],
    previousTracks: [],
    isPlaying: false,
    shuffle: false,
    repeat: "off",
    progressMs: 0,
    progressUpdatedAt: Date.now(),
    authoritativeSyncAt: 0,
    volumePercent: 80,
    previousVolume: 80,
    sourceLabel: isTauriRuntime() ? "Listening for OS Media..." : "Browser Preview",
    isNativeBridge: isTauriRuntime(),
    serverPort: 4190,
    soloistStatus: "disconnected",
    soloistError: null,
    currentLyric: "",
    nextLyric: "",
    actionError: null,

    clearActionError: () => set({ actionError: null }),

    connectSoloist: (wsUrl) => {
      if (activeSoloist) {
        activeSoloist.disconnect();
        activeSoloist = null;
      }
      const trimmed = wsUrl.trim();
      if (!trimmed) return;

      // When opened in a browser from another device on the LAN, point Soloist at the host PC's IP
      const host = typeof window !== "undefined" ? window.location.hostname : "";
      const isRemoteBrowser =
        !isTauriRuntime() && Boolean(host) && host !== "localhost" && host !== "127.0.0.1";
      const resolvedUrl = isRemoteBrowser
        ? trimmed.replace(/127\.0\.0\.1|localhost/gi, host)
        : trimmed;

      activeSoloist = new SoloistClient(resolvedUrl, {
        onStatus: (status, message) => {
          set({
            soloistStatus: status,
            soloistError: message ?? null,
            ...(status === "connected" ? { sourceLabel: "Spotify Soloist" } : {}),
          });
        },
        onUpdate: (snap) => {
          const prevTrack = get().track;
          const patch: Partial<PlayerStore> = {};
          if (snap.track !== undefined) {
            if (snap.track) {
              const nextTrack = toCompanionTrack(snap.track);
              // Preserve already-resolved artist/album/cover if Soloist sends a sparse update for the same track
              if (prevTrack && prevTrack.id === nextTrack.id) {
                if (nextTrack.artist === "Unknown Artist" && prevTrack.artist !== "Unknown Artist") {
                  nextTrack.artist = prevTrack.artist;
                }
                if (!nextTrack.album && prevTrack.album) {
                  nextTrack.album = prevTrack.album;
                }
                if (!nextTrack.coverUrl && prevTrack.coverUrl) {
                  nextTrack.coverUrl = prevTrack.coverUrl;
                }
              }
              patch.track = nextTrack;

              // If cover art is still missing, resolve it via Spotify's public oEmbed endpoint
              if (!nextTrack.coverUrl && nextTrack.spotifySearchUrl.startsWith("https://open.spotify.com/track/")) {
                const trackId = nextTrack.id;
                void fetchSpotifyOembedCover(nextTrack.spotifySearchUrl).then((url) => {
                  if (!url) return;
                  const current = get().track;
                  if (current && current.id === trackId && !current.coverUrl) {
                    set({ track: { ...current, coverUrl: url } });
                    pushSoloistStateToRustServer();
                  }
                });
              }
            } else {
              patch.track = null;
            }
          }
          if (snap.queue !== undefined) {
            patch.queue = snap.queue.map(toCompanionTrack);
          }
          if (snap.previousTracks !== undefined) {
            patch.previousTracks = snap.previousTracks.map(toCompanionTrack);
          }
          if (snap.isPlaying !== undefined) patch.isPlaying = snap.isPlaying;
          if (snap.positionMs !== undefined) {
            const now = Date.now();
            patch.progressMs = snap.positionMs;
            patch.progressUpdatedAt = now;
            patch.authoritativeSyncAt = now;
          }
          if (snap.volume !== undefined && Date.now() >= volumeIgnoreEchoUntil) {
            patch.volumePercent = snap.volume;
          }
          if (snap.shuffle !== undefined) patch.shuffle = snap.shuffle;
          if (snap.repeat !== undefined) patch.repeat = snap.repeat;
          if (snap.deviceName) patch.sourceLabel = `Soloist (${snap.deviceName})`;
          else patch.sourceLabel = "Spotify Soloist";

          set(patch);
          pushSoloistStateToRustServer();
        },
      });
      activeSoloist.connect();
    },

    disconnectSoloist: () => {
      if (activeSoloist) {
        activeSoloist.disconnect();
        activeSoloist = null;
      }
      set({
        soloistStatus: "disconnected",
        soloistError: null,
        queue: [],
        previousTracks: [],
      });
    },

    syncNativeSession: async () => {
      if (!isTauriRuntime()) return;
      try {
        const native = await invoke<NativeMediaState>("get_media_session");
        applyNativeState(native);
      } catch {
        // ignore
      }
    },

    startNativeWatcher: () => {
      if (!isTauriRuntime()) {
        // Standalone webview / LAN mode: bridge live state from Glint Desktop's local HTTP server
        const host = typeof window !== "undefined" ? window.location.hostname || "127.0.0.1" : "127.0.0.1";
        const port = get().serverPort || 4190;
        const apiUrl = `http://${host}:${port}/api/state`;
        let cancelled = false;

        const pollCompanion = async () => {
          if (cancelled) return;
          if (get().soloistStatus === "connected" && get().track) return;
          try {
            const res = await fetch(apiUrl);
            if (!res.ok || cancelled) return;
            const data = (await res.json()) as {
              media?: NativeMediaState;
              currentLyric?: string;
              nextLyric?: string;
            };
            if (data.media) {
              applyNativeState(data.media);
            }
            if (data.currentLyric || data.nextLyric) {
              get().setLiveLyrics(data.currentLyric ?? "", data.nextLyric ?? "");
            }
          } catch {
            // companion server unreachable
          }
        };

        void pollCompanion();
        const id = window.setInterval(() => void pollCompanion(), 1000);
        return () => {
          cancelled = true;
          window.clearInterval(id);
        };
      }

      invoke<number>("get_companion_port")
        .then((port) => set({ serverPort: port }))
        .catch(() => {});

      void get().syncNativeSession();
      let unlisten: (() => void) | null = null;
      listen<NativeMediaState>("media-session-update", (event) => {
        applyNativeState(event.payload);
      }).then((fn) => {
        unlisten = fn;
      });

      return () => {
        unlisten?.();
      };
    },

    setLiveLyrics: (currentLyric, nextLyric) => {
      if (get().currentLyric === currentLyric && get().nextLyric === nextLyric) return;
      set({ currentLyric, nextLyric });
    },

    loadPreviewTrack: (title, artist, album = "", coverUrl = "", durationMs = 200_000) => {
      applyNativeState({
        active: true,
        sourceApp: "Preview Mode",
        title,
        artist,
        album,
        coverDataUrl: coverUrl || null,
        isPlaying: true,
        positionMs: 0,
        durationMs,
      });
    },

    tickProgress: () => {
      const { track, isPlaying, progressMs, progressUpdatedAt } = get();
      if (!isPlaying || !track) return;
      const now = Date.now();
      const elapsed = Math.max(0, Math.min(2000, now - progressUpdatedAt));
      if (elapsed === 0) return;
      set({
        progressMs: Math.min(progressMs + elapsed, track.durationMs),
        progressUpdatedAt: now,
      });
    },

    setVolumePreview: (volumePercent) => {
      const clamped = Math.max(0, Math.min(100, Math.round(volumePercent)));
      if (get().volumePercent === clamped) return;
      const now = Date.now();
      volumeIgnoreEchoUntil = now + 450;
      set({ volumePercent: clamped });
      if (activeSoloist?.isConnected()) {
        if (now - lastVolumeSentAt >= 100) {
          lastVolumeSentAt = now;
          window.clearTimeout(volumePendingTimer);
          activeSoloist.sendCommand("set_volume", { volume: clamped });
        } else {
          window.clearTimeout(volumePendingTimer);
          volumePendingTimer = window.setTimeout(() => {
            lastVolumeSentAt = Date.now();
            activeSoloist?.sendCommand("set_volume", { volume: get().volumePercent });
          }, 100);
        }
      }
    },

    setProgressPreview: (positionMs) => {
      set({ progressMs: positionMs, progressUpdatedAt: Date.now() });
    },

    toggleMute: () => {
      const { volumePercent, previousVolume } = get();
      const target = volumePercent > 0 ? 0 : previousVolume > 0 ? previousVolume : 80;
      if (volumePercent > 0) set({ previousVolume: volumePercent });
      get().setVolume(target);
    },

    togglePlay: async () => {
      const nextPlaying = !get().isPlaying;
      set({ isPlaying: nextPlaying });

      if (activeSoloist?.isConnected()) {
        activeSoloist.sendCommand(nextPlaying ? "play" : "pause");
        return;
      }

      if (!isTauriRuntime()) {
        const host = window.location.hostname || "127.0.0.1";
        void fetch(`http://${host}:${get().serverPort || 4190}/api/control`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "toggle_play" }),
        }).catch(() => {});
        return;
      }
      try {
        set({ actionError: null });
        await invoke("media_toggle_play");
      } catch (err) {
        set({ actionError: err instanceof Error ? err.message : String(err) });
      }
    },

    nextTrack: async () => {
      if (activeSoloist?.isConnected()) {
        activeSoloist.sendCommand("skip_next");
        return;
      }
      if (!isTauriRuntime()) {
        const host = window.location.hostname || "127.0.0.1";
        void fetch(`http://${host}:${get().serverPort || 4190}/api/control`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "next" }),
        }).catch(() => {});
        return;
      }
      try {
        set({ actionError: null });
        await invoke("media_next");
      } catch (err) {
        set({ actionError: err instanceof Error ? err.message : String(err) });
      }
    },

    previousTrack: async () => {
      if (activeSoloist?.isConnected()) {
        activeSoloist.sendCommand("skip_prev");
        return;
      }
      if (!isTauriRuntime()) {
        const host = window.location.hostname || "127.0.0.1";
        void fetch(`http://${host}:${get().serverPort || 4190}/api/control`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "previous" }),
        }).catch(() => {});
        return;
      }
      try {
        set({ actionError: null });
        await invoke("media_previous");
      } catch (err) {
        set({ actionError: err instanceof Error ? err.message : String(err) });
      }
    },

    seek: async (positionMs) => {
      const clamped = Math.max(0, Math.floor(positionMs));
      const now = Date.now();
      set({ progressMs: clamped, progressUpdatedAt: now, authoritativeSyncAt: now });
      if (activeSoloist?.isConnected()) {
        activeSoloist.sendCommand("seek", { position_ms: clamped });
        return;
      }
      if (!isTauriRuntime()) {
        const host = window.location.hostname || "127.0.0.1";
        void fetch(`http://${host}:${get().serverPort || 4190}/api/control`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "seek", positionMs: clamped }),
        }).catch(() => {});
        return;
      }
      try {
        set({ actionError: null });
        await invoke("media_seek", { positionMs: clamped });
      } catch {
        // graceful fallback
      }
    },

    setVolume: (volumePercent) => {
      const clamped = Math.max(0, Math.min(100, Math.round(volumePercent)));
      const now = Date.now();
      volumeIgnoreEchoUntil = now + 450;
      lastVolumeSentAt = now;
      window.clearTimeout(volumePendingTimer);
      set({ volumePercent: clamped, ...(clamped > 0 ? { previousVolume: clamped } : {}) });
      if (activeSoloist?.isConnected()) {
        activeSoloist.sendCommand("set_volume", { volume: clamped });
      }
    },

    toggleShuffle: () => {
      const next = !get().shuffle;
      set({ shuffle: next });
      if (activeSoloist?.isConnected()) {
        activeSoloist.sendCommand("set_shuffle", { enabled: next });
      }
    },

    cycleRepeat: () => {
      const next = NEXT_REPEAT[get().repeat];
      set({ repeat: next });
      if (activeSoloist?.isConnected()) {
        activeSoloist.sendCommand("set_repeat", { mode: next });
      }
    },

    refreshQueue: () => {
      if (activeSoloist?.isConnected()) {
        activeSoloist.sendCommand("get_queue", { limit: 25 });
      }
    },

    addToQueue: (uriOrUrl) => {
      if (!activeSoloist?.isConnected()) {
        return { ok: false, error: "Connect Spotify Soloist first." };
      }
      const uri = normalizeSpotifyTrackUri(uriOrUrl);
      if (!uri) {
        return { ok: false, error: "Paste a valid Spotify track URL or spotify:track: URI." };
      }
      activeSoloist.sendCommand("add_to_queue", { uri });
      window.setTimeout(() => {
        activeSoloist?.sendCommand("get_queue", { limit: 25 });
      }, 350);
      return { ok: true };
    },

    playTrackUri: (uri) => {
      if (!uri || !activeSoloist?.isConnected()) return;
      activeSoloist.sendCommand("play", { uri });
    },
  };
});
