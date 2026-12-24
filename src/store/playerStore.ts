import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { DEMO_TRACKS, type DemoTrack } from "@/lib/demo/demoData";
import { DemoPlayer } from "@/lib/demo/demoPlayer";
import { AndroidPlayer, canPlayOnAndroid } from "@/lib/local/androidPlayer";
import { loadLocalCover } from "@/lib/local/covers";
import { LocalPlayer } from "@/lib/local/localPlayer";
import { DEFAULT_SOUND, type SoundSettings } from "@/lib/local/sound";
import { TrackFinder } from "@/lib/local/playlists";
import { forgetQueue, loadQueue, type QueueOffer, readPosition, updateSnapshot } from "@/lib/local/savedQueue";
import type { LocalPlayerApi, LocalPlayerState, LocalTrack, PlayOptions } from "@/lib/local/types";
import { type ComputerLyrics, fetchComputerLyrics } from "@/lib/lyrics/computerLyrics";
import { canPlayLocal, getAndroidBridge, isDemoMode, isMainWindow, isTauriRuntime } from "@/lib/runtime";
import {
  SoloistClient,
  type SoloistConnectionStatus,
  type SoloistParsedTrack,
} from "@/lib/soloist/soloistClient";
import { VolumeHold } from "@/lib/soloist/volumeHold";
import { SoloistQueueManager } from "@/lib/soloist/queueManager";
import { useLibraryStore } from "@/store/libraryStore";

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
  speed?: number;
}

export interface CompanionTrack {
  id: string;
  uri?: string;
  queueSource?: string;
  queueUid?: string;
  title: string;
  artist: string;
  album: string;
  coverUrl: string | null;
  durationMs: number;
  spotifySearchUrl: string;
}

/** Waits until the saved library has been read. New files may still be looked for after that. */
function libraryLoaded(): Promise<void> {
  const loaded = () => !["idle", "loading"].includes(useLibraryStore.getState().status);
  if (loaded()) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = useLibraryStore.subscribe(() => {
      if (!loaded()) return;
      stop();
      resolve();
    });
  });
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
    queueUid: t.queueUid,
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

/** Playback commands sent to the main window by the mini widget, global shortcuts, and LAN devices. */
interface ControlCommand {
  action:
    | "toggle_play"
    | "next"
    | "previous"
    | "seek"
    | "set_volume"
    | "toggle_shuffle"
    | "cycle_repeat";
  positionMs?: number;
  volume?: number;
}

/** What the mini widget needs to mirror local playback, which only exists in the main window. */
type LocalMirror = Pick<
  PlayerStore,
  "localActive" | "isPlaying" | "progressMs" | "speed" | "volumePercent" | "shuffle" | "repeat" | "sourceLabel"
> & {
  /** Left out while unchanged, because it includes the cover image. */
  track?: CompanionTrack | null;
  /** The first song in the queue, or null when it's empty. */
  next?: CompanionTrack | null;
};

const LOCAL_SOURCE_LABEL = "Local Files";
/** Rows sent to the queue panel. Everything after them still plays. */
const LOCAL_QUEUE_ROWS = 50;

let localPlayer: LocalPlayerApi | null = null;
let sound = DEFAULT_SOUND;
const localCovers = new Map<string, string>();
let lastMirroredTrack: CompanionTrack | null | undefined;
let lastMirroredNext: string | undefined;
let lastMirrorAt = 0;

let activeSoloist: SoloistClient | null = null;
let lastVolumeSentAt = 0;
let volumeIgnoreEchoUntil = 0;
let volumePendingTimer = 0;
let lastMediaOwner = "";
/** Mini window: true while the main window has Spotify silenced to skip a track. */
let mainHoldsVolume = false;
/** Survives a crash or lost connection, so Spotify is never left silent. */
const HELD_VOLUME_KEY = "glint_held_volume";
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
  /** How fast the position moves. 1 unless Glint plays a song at another speed. */
  speed: number;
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
  /** Web player: lyrics from the computer. Null when it has none yet, undefined when it can't share them. */
  computerLyrics: ComputerLyrics | null | undefined;
  actionError: string | null;
  androidNeedsPermission: boolean;
  /** True while Glint itself is playing files from this computer. */
  localActive: boolean;
  /** Android: another app is playing and shown, but Glint's own queue is still waiting. */
  localHeld: boolean;
  /** The last change to Up next can be taken back. */
  canUndoQueue: boolean;
  /** The queue of local songs from last time, while nothing local plays. */
  savedQueue: QueueOffer | null;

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
  /** Plays an Up Next entry while keeping the rest of the queue. */
  playQueueItem: (index: number) => void;
  removeFromQueue: (index: number) => void;
  moveInQueue: (from: number, to: number) => void;
  /** Empties Up next for local songs. */
  clearQueue: () => void;
  undoQueueEdit: () => void;
  /** The local song playing now and everything after it. */
  localUpNext: () => LocalTrack[];
  /** Looks for a queue from last time. */
  findSavedQueue: () => Promise<void>;
  resumeSavedQueue: () => Promise<void>;
  forgetSavedQueue: () => void;
  /** Both return a message to show if nothing could be opened. */
  pickLocalMedia: (folder: boolean) => Promise<string | null>;
  /** Replaces the queue with these songs. */
  playLocalTracks: (tracks: LocalTrack[], options?: PlayOptions) => Promise<void>;
  setSound: (sound: SoundSettings) => void;
  /** Adds songs to the queue, or plays them when nothing local is loaded. */
  queueLocalTracks: (tracks: LocalTrack[], where: "next" | "end") => Promise<void>;
  resumeLocal: () => void;
  openLocalPaths: (paths: string[]) => Promise<string | null>;
  stopLocal: () => void;
}

const NEXT_REPEAT: Record<RepeatMode, RepeatMode> = {
  off: "context",
  context: "track",
  track: "off",
};

/** Whether something is playing that lets Glint shuffle and repeat: its own songs, or Spotify through Soloist. */
export const canShuffleAndRepeat = (s: Pick<PlayerStore, "localActive" | "soloistStatus">) =>
  s.localActive || s.soloistStatus === "connected";

export const usePlayerStore = create<PlayerStore>((set, get) => {
  const pushSoloistStateToRustServer = () => {
    if (!isMainWindow()) return;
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
        ...(s.speed !== 1 && { speed: s.speed }),
      },
    }).catch(() => {});
  };

  const applyNativeState = (native: NativeMediaState) => {
    if (get().localActive) return;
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

    const speed = native.speed ?? 1;
    if (speed !== get().speed) set({ speed });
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

  const pushVolume = (v: number) => {
    if (controlLocal({ action: "set_volume", volume: v }) || isDemoMode()) return;
    // While Spotify is silenced, a new volume is applied when the sound comes back
    if (volumeHold.setVolume(v)) return;
    if (mainHoldsVolume) {
      emit("glint-control", { action: "set_volume", volume: v }).catch(() => {});
      return;
    }
    const androidBridge = getAndroidBridge();
    if (androidBridge) {
      androidBridge.setVolume(v);
    } else if (activeSoloist?.isConnected()) {
      activeSoloist.sendCommand("set_volume", { volume: v });
    } else if (isTauriRuntime()) {
      invoke("media_set_volume", { volumePercent: v }).catch(() => {});
    } else {
      const host = window.location.hostname || "127.0.0.1";
      void fetch(`http://${host}:${get().serverPort || 4190}/api/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_volume", volume: v }),
      }).catch(() => {});
    }
  };

  /** Sends a command to local playback. Returns false if local playback is not active. */
  const controlLocal = (cmd: ControlCommand): boolean => {
    if (!get().localActive) return false;
    if (!localPlayer) {
      // Mini window: the player lives in the main window
      emit("glint-control", cmd).catch(() => {});
      return true;
    }
    switch (cmd.action) {
      case "toggle_play":
        localPlayer.toggle();
        break;
      case "next":
        localPlayer.next();
        break;
      case "previous":
        localPlayer.previous();
        break;
      case "seek":
        localPlayer.seek(cmd.positionMs ?? 0);
        break;
      case "set_volume":
        localPlayer.setVolume(cmd.volume ?? 80);
        break;
      case "toggle_shuffle":
        localPlayer.toggleShuffle();
        break;
      case "cycle_repeat":
        localPlayer.setRepeat(NEXT_REPEAT[localPlayer.state().repeat]);
        break;
    }
    return true;
  };

  const localToCompanion = (t: LocalTrack, durationMs = t.durationMs): CompanionTrack => ({
    id: makeTrackId(t.title, t.artist),
    queueUid: t.path,
    title: t.title,
    artist: t.artist,
    album: t.album,
    coverUrl: localCovers.get(t.path) || null,
    durationMs,
    spotifySearchUrl: `https://open.spotify.com/search/${encodeURIComponent(`${t.title} ${t.artist}`)}`,
  });

  /** Loads missing covers for the current track and the visible queue, then redraws once. */
  let coversLoading = false;
  const loadLocalCovers = async (tracks: LocalTrack[]) => {
    if (coversLoading) return;
    coversLoading = true;
    for (const [i, t] of tracks.entries()) {
      if (localCovers.has(t.path)) continue;
      localCovers.set(t.path, (await loadLocalCover(t)) ?? "");
      if (!get().localActive) break;
      if (localPlayer && (i === 0 || i === tracks.length - 1 || i % 8 === 0)) applyLocalState(localPlayer.state());
    }
    coversLoading = false;
    if (localPlayer && get().localActive) applyLocalState(localPlayer.state());
  };

  const mirrorLocalState = (force = false) => {
    const s = get();
    const now = Date.now();
    const trackChanged = s.track !== lastMirroredTrack;
    const nextUp = s.queue[0]?.queueUid;
    const nextChanged = nextUp !== lastMirroredNext;
    if (!force && !trackChanged && !nextChanged && now - lastMirrorAt < 900) return;
    lastMirrorAt = now;
    lastMirroredTrack = s.track;
    lastMirroredNext = nextUp;
    const { localActive, isPlaying, progressMs, speed, volumePercent, shuffle, repeat, sourceLabel } = s;
    const mirror: LocalMirror = { localActive, isPlaying, progressMs, speed, volumePercent, shuffle, repeat, sourceLabel };
    if (force || trackChanged) mirror.track = s.track;
    if (force || nextChanged) mirror.next = s.queue[0] ? { ...s.queue[0], coverUrl: null } : null;
    emit("glint-local-state", mirror).catch(() => {});
    pushSoloistStateToRustServer();
  };

  const applyLocalState = (s: LocalPlayerState) => {
    if (!get().localActive) return;
    if (!s.current) {
      get().stopLocal();
      return;
    }
    const prev = get();
    const upcoming = s.upcoming.slice(0, LOCAL_QUEUE_ROWS);
    const next = localToCompanion(s.current, s.durationMs);
    // Keep the same object while nothing changed, so position updates stay cheap
    const sameTrack =
      prev.track?.queueUid === next.queueUid &&
      prev.track?.coverUrl === next.coverUrl &&
      prev.track?.durationMs === next.durationMs;
    const now = Date.now();
    set({
      track: sameTrack ? prev.track : next,
      queue: upcoming.map((t) => localToCompanion(t)),
      previousTracks: s.history.slice(-6).reverse().map((t) => localToCompanion(t)),
      isPlaying: s.isPlaying,
      shuffle: s.shuffle,
      repeat: s.repeat,
      canUndoQueue: s.canUndo,
      savedQueue: null,
      volumePercent: s.volume,
      speed: s.speed,
      progressMs: s.positionMs,
      progressUpdatedAt: now,
      authoritativeSyncAt: now,
      sourceLabel: LOCAL_SOURCE_LABEL,
    });
    const changed =
      !sameTrack || prev.isPlaying !== s.isPlaying || prev.volumePercent !== s.volume || prev.speed !== s.speed ||
      prev.shuffle !== s.shuffle || prev.repeat !== s.repeat;
    if (isMainWindow()) mirrorLocalState(changed);
    if ([s.current, ...upcoming].some((t) => !localCovers.has(t.path))) {
      void loadLocalCovers([s.current, ...upcoming]);
    }
  };

  /** Android's player, once it's needed. */
  let lastPlaybackError: number | null = null;
  const androidPlayer = (): AndroidPlayer => {
    if (!(localPlayer instanceof AndroidPlayer)) {
      localPlayer = new AndroidPlayer();
      localPlayer.setSound(sound);
    }
    return localPlayer as AndroidPlayer;
  };

  /** Follows Android's media service, which may have moved on or stopped while the page was asleep. */
  const syncAndroidPlayer = (otherAppPlaying: boolean) => {
    const player = androidPlayer();
    const playback = player.sync();
    if (playback.errorId !== lastPlaybackError) {
      // An error from before the page opened is old news
      if (playback.error && lastPlaybackError !== null) set({ actionError: playback.error });
      lastPlaybackError = playback.errorId;
    }
    const held =
      playback.active && !playback.isPlaying && (get().localHeld || (playback.yielded && otherAppPlaying));
    const wasActive = get().localActive;
    const active = playback.active && !held;
    if (get().localHeld !== held) set({ localHeld: held });
    if (active) {
      if (!wasActive) set({ localActive: true });
      applyLocalState(player.state());
    } else if (wasActive) {
      returnToOtherSource();
    }
  };

  /** Pauses whatever else is playing and readies the player on desktop or in the demo. */
  const takeOver = async (): Promise<LocalPlayerApi> => {
    if (!get().localActive && get().isPlaying) await get().togglePlay();
    localPlayer ??= isDemoMode() ? new DemoPlayer(applyLocalState) : new LocalPlayer({
      onChange: applyLocalState,
      onError: (actionError) => set({ actionError }),
    });
    localPlayer.setSound(sound);
    set({ localActive: true, savedQueue: null, actionError: null });
    return localPlayer;
  };

  /** Shows whatever Soloist or the system is playing after local playback ends. */
  const returnToOtherSource = () => {
    set({
      localActive: false,
      canUndoQueue: false,
      track: null,
      queue: [],
      previousTracks: [],
      isPlaying: false,
      shuffle: false,
      repeat: "off",
      progressMs: 0,
      speed: 1,
      sourceLabel: "Waiting for media...",
    });
    if (!get().localHeld) void get().findSavedQueue();
    if (activeSoloist?.isConnected()) {
      activeSoloist.sendCommand("get_state");
      queueManager.refresh();
    }
    void get().syncNativeSession();
    void syncSystemVolume();
  };

  const runControl = (cmd: ControlCommand) => {
    const s = get();
    switch (cmd.action) {
      case "toggle_play":
        return void s.togglePlay();
      case "next":
        return void s.nextTrack();
      case "previous":
        return void s.previousTrack();
      case "seek":
        return void s.seek(cmd.positionMs ?? 0);
      case "set_volume":
        return s.setVolume(cmd.volume ?? 80);
      case "toggle_shuffle":
        return s.toggleShuffle();
      case "cycle_repeat":
        return s.cycleRepeat();
    }
  };

  /** Connects the main and mini windows. Returns a cleanup function. */
  const linkWindows = () => {
    const pending = isMainWindow()
      ? [
          listen<ControlCommand>("glint-control", (e) => runControl(e.payload)),
          listen("glint-local-request", () => {
            if (get().localActive) mirrorLocalState(true);
          }),
        ]
      : [
          listen<boolean>("glint-volume-hold", (e) => {
            mainHoldsVolume = e.payload;
            volumeIgnoreEchoUntil = Date.now() + 1000;
          }),
          listen<LocalMirror>("glint-local-state", (e) => {
            const wasActive = get().localActive;
            if (!e.payload.localActive) {
              if (wasActive) returnToOtherSource();
              return;
            }
            // Joined mid-song without the track: ask for a full update
            if (!wasActive && !e.payload.track) {
              emit("glint-local-request").catch(() => {});
              return;
            }
            const now = Date.now();
            const { volumePercent, next, ...rest } = e.payload;
            set({
              ...rest,
              ...(next === undefined ? {} : { queue: next ? [next] : [] }),
              ...(now >= volumeIgnoreEchoUntil ? { volumePercent } : {}),
              progressUpdatedAt: now,
              authoritativeSyncAt: now,
            });
          }),
        ];
    if (!isMainWindow()) {
      void Promise.all(pending).then(() => emit("glint-local-request")).catch(() => {});
    }
    return () => pending.forEach((p) => void p.then((unlisten) => unlisten()).catch(() => {}));
  };

  /** Reads the system volume, unless something else owns the slider right now. */
  const syncSystemVolume = async () => {
    if (!isTauriRuntime() || getAndroidBridge()) return;
    const systemOwnsSlider = () =>
      !get().localActive && !activeSoloist?.isConnected() && Date.now() >= volumeIgnoreEchoUntil;
    if (!systemOwnsSlider()) return;
    try {
      const vol = await invoke<number>("media_get_volume");
      if (!Number.isFinite(vol) || !systemOwnsSlider()) return;
      const clamped = Math.max(0, Math.min(100, Math.round(vol)));
      if (clamped !== get().volumePercent) set({ volumePercent: clamped });
    } catch {
      // volume is unavailable on this platform
    }
  };

  /** Tells the Rust side who controls playback, so its OS media watcher does not overwrite it. */
  const syncMediaOwner = () => {
    if (!isMainWindow()) return;
    const owner = get().localActive
      ? "local"
      : get().soloistStatus === "connected" && get().track
      ? "soloist"
      : "system";
    if (owner === lastMediaOwner) return;
    lastMediaOwner = owner;
    invoke("set_media_owner", { owner }).catch(() => {});
  };

  const volumeHold = new VolumeHold({
    send: (command, extra) => activeSoloist?.sendCommand(command, extra) ?? false,
    save: (v) => {
      if (v === null) localStorage.removeItem(HELD_VOLUME_KEY);
      else localStorage.setItem(HELD_VOLUME_KEY, String(v));
    },
    load: () => {
      const saved = localStorage.getItem(HELD_VOLUME_KEY);
      return saved === null ? null : Number(saved);
    },
  });

  /** Silences Spotify without the volume sliders moving. */
  const setSpotifyMuted = (muted: boolean) => {
    if (!isMainWindow()) return;
    if (!muted) volumeHold.release();
    else if (!get().localActive) volumeHold.hold(get().volumePercent);
    else return;
    emit("glint-volume-hold", muted).catch(() => {});
  };

  const queueManager = new SoloistQueueManager({
    setMuted: setSpotifyMuted,
    remainingMs: () => {
      const s = get();
      if (!s.isPlaying || !s.track || s.repeat === "track" || s.localActive) return null;
      return Math.max(0, s.track.durationMs - s.progressMs - (Date.now() - s.progressUpdatedAt));
    },
    autoSkip: isMainWindow(),
    send: (command, extra) => activeSoloist?.sendCommand(command, extra) ?? false,
    onChange: (visible) => {
      if (!get().localActive) set({ queue: visible.map(toCompanionTrack) });
    },
    onError: (actionError) => set({ actionError }),
  });

  return {
    track: null,
    queue: [],
    previousTracks: [],
    isPlaying: false,
    shuffle: false,
    repeat: "off",
    progressMs: 0,
    progressUpdatedAt: Date.now(),
    speed: 1,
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
    computerLyrics: undefined,
    actionError: null,
    androidNeedsPermission: false,
    localActive: false,
    localHeld: false,
    canUndoQueue: false,
    savedQueue: null,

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
          const wasConnected = get().soloistStatus === "connected";
          set({
            soloistStatus: status,
            soloistError: message ?? null,
            ...(status === "connected" && !get().localActive ? { sourceLabel: "Spotify Soloist" } : {}),
          });
          if (status === "connected") {
            if (isMainWindow()) volumeHold.resume();
            queueManager.refresh();
          } else if (wasConnected) {
            queueManager.reset();
            if (!get().localActive) set({ queue: [], previousTracks: [] });
            // Hand the display and volume slider back to the system
            void syncSystemVolume();
            void get().syncNativeSession();
          }
          syncMediaOwner();
        },
        onUpdate: (snap) => {
          if (get().localActive) {
            if (snap.volume !== undefined) volumeHold.handleReport(snap.volume);
            // Keep the Spotify queue current in the background, but leave the display alone
            if (snap.queue !== undefined) queueManager.handleQueue(snap.queue);
            if (snap.track?.uri) queueManager.handleTrack(snap.track.uri, snap.trackChanged ?? false);
            return;
          }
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
            queueManager.handleQueue(snap.queue);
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
          if (
            snap.volume !== undefined &&
            !volumeHold.handleReport(snap.volume) &&
            !mainHoldsVolume &&
            Date.now() >= volumeIgnoreEchoUntil
          ) {
            patch.volumePercent = snap.volume;
          }
          if (snap.shuffle !== undefined) patch.shuffle = snap.shuffle;
          if (snap.repeat !== undefined) patch.repeat = snap.repeat;
          if (snap.deviceName) patch.sourceLabel = `Soloist (${snap.deviceName})`;
          else patch.sourceLabel = "Spotify Soloist";

          set(patch);
          if (snap.track?.uri) {
            queueManager.handleTrack(snap.track.uri, snap.trackChanged ?? false);
            if (snap.trackChanged) queueManager.refresh();
          }
          queueManager.handlePlayback();
          syncMediaOwner();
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
        ...(get().localActive ? {} : { queue: [], previousTracks: [] }),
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
      if (isDemoMode()) {
        const toDemoCompanion = (d: DemoTrack): CompanionTrack => ({
          id: d.id,
          uri: d.uri,
          title: d.title,
          artist: d.artist,
          album: d.album,
          coverUrl: d.coverUrl,
          durationMs: d.durationMs,
          spotifySearchUrl: `https://open.spotify.com/search/${encodeURIComponent(`${d.title} ${d.artist}`)}`,
        });

        const loadDemoAt = (index: number) => {
          const safeIdx = ((index % DEMO_TRACKS.length) + DEMO_TRACKS.length) % DEMO_TRACKS.length;
          const cur = DEMO_TRACKS[safeIdx];
          const upcoming = Array.from({ length: DEMO_TRACKS.length - 1 }, (_, k) =>
            toDemoCompanion(DEMO_TRACKS[(safeIdx + 1 + k) % DEMO_TRACKS.length])
          );
          const prev = [toDemoCompanion(DEMO_TRACKS[(safeIdx - 1 + DEMO_TRACKS.length) % DEMO_TRACKS.length])];
          set({
            track: toDemoCompanion(cur),
            isPlaying: true,
            progressMs: 0,
            progressUpdatedAt: Date.now(),
            sourceLabel: cur.sourceApp,
            soloistStatus: "connected",
            queue: upcoming,
            previousTracks: prev,
            actionError: null,
          });
        };

        if (!get().track) {
          loadDemoAt(0);
        }
        return () => {};
      }

      // Standalone Android app: poll native Android MediaSessionManager bridge directly
      const androidBridge = getAndroidBridge();
      if (androidBridge) {
        let cancelled = false;
        const pollAndroid = () => {
          if (cancelled) return;
          try {
            const raw = androidBridge.getMediaSessionJson();
            const parsed = JSON.parse(raw) as NativeMediaState & {
              hasPermission?: boolean;
              volumePercent?: number;
            };
            const needsPerm = parsed.hasPermission === false;
            if (get().androidNeedsPermission !== needsPerm) {
              set({ androidNeedsPermission: needsPerm });
            }
            if (
              typeof parsed.volumePercent === "number" &&
              Date.now() > volumeIgnoreEchoUntil &&
              parsed.volumePercent !== get().volumePercent
            ) {
              set({ volumePercent: parsed.volumePercent });
            }
            if (canPlayOnAndroid()) {
              syncAndroidPlayer(Boolean(parsed.isPlaying));
              if (get().localActive) return;
            }
            if (needsPerm) {
              set({
                track: null,
                isPlaying: false,
                sourceLabel: "Media Access Needed",
              });
              return;
            }
            applyNativeState(parsed);
          } catch {
            // ignore transient bridge errors
          }
        };
        pollAndroid();
        const id = window.setInterval(pollAndroid, 600);
        window.addEventListener("glint-local-playback", pollAndroid);
        return () => {
          cancelled = true;
          window.clearInterval(id);
          window.removeEventListener("glint-local-playback", pollAndroid);
        };
      }

      if (!isTauriRuntime()) {
        // Standalone webview / LAN mode: bridge live state from Glint Desktop's local HTTP server
        const host = typeof window !== "undefined" ? window.location.hostname || "127.0.0.1" : "127.0.0.1";
        const port = get().serverPort || 4190;
        const baseUrl = `http://${host}:${port}`;
        let cancelled = false;
        let lyricsVersion: number | undefined;

        const pollCompanion = async () => {
          if (cancelled) return;
          try {
            const res = await fetch(`${baseUrl}/api/state`);
            // This device was removed, so the server now has the page to pair it again
            if (res.status === 401) window.location.reload();
            if (!res.ok || cancelled) return;
            const data = (await res.json()) as {
              media?: NativeMediaState;
              currentLyric?: string;
              nextLyric?: string;
              lyricsVersion?: number;
            };
            // First, so a new song doesn't start with the old lyrics
            if (data.lyricsVersion !== lyricsVersion) {
              const computerLyrics = await fetchComputerLyrics(baseUrl);
              if (cancelled) return;
              if (computerLyrics !== undefined) lyricsVersion = data.lyricsVersion;
              set({ computerLyrics });
            }
            if (get().soloistStatus === "connected" && get().track) return;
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

      syncMediaOwner();
      const unlinkWindows = linkWindows();
      void syncSystemVolume();
      const volumeTimer = window.setInterval(() => void syncSystemVolume(), 2000);

      void get().syncNativeSession();
      let unlisten: (() => void) | null = null;
      listen<NativeMediaState>("media-session-update", (event) => {
        applyNativeState(event.payload);
      }).then((fn) => {
        unlisten = fn;
      });

      return () => {
        window.clearInterval(volumeTimer);
        unlinkWindows();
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
      const { track, isPlaying, progressMs, progressUpdatedAt, repeat } = get();
      if (!isPlaying || !track) return;
      const now = Date.now();
      const elapsed = Math.max(0, Math.min(2000, now - progressUpdatedAt)) * get().speed;
      if (elapsed === 0) return;
      const nextPos = progressMs + elapsed;
      if (isDemoMode() && !get().localActive && nextPos >= track.durationMs) {
        if (repeat === "track") {
          set({ progressMs: 0, progressUpdatedAt: now });
        } else {
          void get().nextTrack();
        }
        return;
      }
      set({
        progressMs: Math.min(nextPos, track.durationMs),
        progressUpdatedAt: now,
      });
    },

    setVolumePreview: (volumePercent) => {
      const clamped = Math.max(0, Math.min(100, Math.round(volumePercent)));
      if (get().volumePercent === clamped) return;
      const now = Date.now();
      volumeIgnoreEchoUntil = now + 450;
      set({ volumePercent: clamped });
      if (now - lastVolumeSentAt >= 90) {
        lastVolumeSentAt = now;
        window.clearTimeout(volumePendingTimer);
        pushVolume(clamped);
      } else {
        window.clearTimeout(volumePendingTimer);
        volumePendingTimer = window.setTimeout(() => {
          lastVolumeSentAt = Date.now();
          pushVolume(get().volumePercent);
        }, 90);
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
      if (controlLocal({ action: "toggle_play" })) return;
      // With nothing else to play, carry on where the last queue stopped
      if (!get().track && get().savedQueue) return get().resumeSavedQueue();
      const nextPlaying = !get().isPlaying;
      set({ isPlaying: nextPlaying, progressUpdatedAt: Date.now() });

      if (isDemoMode()) return;

      const androidBridge = getAndroidBridge();
      if (androidBridge) {
        androidBridge.togglePlay();
        return;
      }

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
      if (controlLocal({ action: "next" })) return;
      if (isDemoMode()) {
        const curIdx = Math.max(0, DEMO_TRACKS.findIndex((d) => d.id === get().track?.id));
        const nextIdx = get().shuffle
          ? (curIdx + 1 + Math.floor(Math.random() * (DEMO_TRACKS.length - 1))) % DEMO_TRACKS.length
          : (curIdx + 1) % DEMO_TRACKS.length;
        const cur = DEMO_TRACKS[nextIdx];
        const toComp = (d: DemoTrack): CompanionTrack => ({
          id: d.id,
          uri: d.uri,
          title: d.title,
          artist: d.artist,
          album: d.album,
          coverUrl: d.coverUrl,
          durationMs: d.durationMs,
          spotifySearchUrl: `https://open.spotify.com/search/${encodeURIComponent(`${d.title} ${d.artist}`)}`,
        });
        set({
          track: toComp(cur),
          isPlaying: true,
          progressMs: 0,
          progressUpdatedAt: Date.now(),
          sourceLabel: cur.sourceApp,
          queue: Array.from({ length: DEMO_TRACKS.length - 1 }, (_, k) =>
            toComp(DEMO_TRACKS[(nextIdx + 1 + k) % DEMO_TRACKS.length])
          ),
          previousTracks: [toComp(DEMO_TRACKS[curIdx]), ...get().previousTracks.slice(0, 5)],
        });
        return;
      }
      const androidBridge = getAndroidBridge();
      if (androidBridge) {
        androidBridge.nextTrack();
        return;
      }
      if (activeSoloist?.isConnected()) {
        queueManager.beforeSkip();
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
      if (controlLocal({ action: "previous" })) return;
      if (isDemoMode()) {
        if (get().progressMs > 4000) {
          set({ progressMs: 0, progressUpdatedAt: Date.now() });
          return;
        }
        const curIdx = Math.max(0, DEMO_TRACKS.findIndex((d) => d.id === get().track?.id));
        const prevIdx = (curIdx - 1 + DEMO_TRACKS.length) % DEMO_TRACKS.length;
        const cur = DEMO_TRACKS[prevIdx];
        const toComp = (d: DemoTrack): CompanionTrack => ({
          id: d.id,
          uri: d.uri,
          title: d.title,
          artist: d.artist,
          album: d.album,
          coverUrl: d.coverUrl,
          durationMs: d.durationMs,
          spotifySearchUrl: `https://open.spotify.com/search/${encodeURIComponent(`${d.title} ${d.artist}`)}`,
        });
        set({
          track: toComp(cur),
          isPlaying: true,
          progressMs: 0,
          progressUpdatedAt: Date.now(),
          sourceLabel: cur.sourceApp,
          queue: Array.from({ length: DEMO_TRACKS.length - 1 }, (_, k) =>
            toComp(DEMO_TRACKS[(prevIdx + 1 + k) % DEMO_TRACKS.length])
          ),
        });
        return;
      }
      const androidBridge = getAndroidBridge();
      if (androidBridge) {
        androidBridge.previousTrack();
        return;
      }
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
      if (controlLocal({ action: "seek", positionMs: clamped }) || isDemoMode()) return;
      const androidBridge = getAndroidBridge();
      if (androidBridge) {
        androidBridge.seekMs(clamped);
        return;
      }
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
      pushVolume(clamped);
    },

    toggleShuffle: () => {
      if (controlLocal({ action: "toggle_shuffle" }) || !canShuffleAndRepeat(get())) return;
      const next = !get().shuffle;
      set({ shuffle: next });
      if (activeSoloist?.isConnected()) {
        activeSoloist.sendCommand("set_shuffle", { enabled: next });
      }
    },

    cycleRepeat: () => {
      if (controlLocal({ action: "cycle_repeat" }) || !canShuffleAndRepeat(get())) return;
      const next = NEXT_REPEAT[get().repeat];
      set({ repeat: next });
      if (activeSoloist?.isConnected()) {
        activeSoloist.sendCommand("set_repeat_context", { enabled: next === "context" });
        activeSoloist.sendCommand("set_repeat_track", { enabled: next === "track" });
      }
    },

    refreshQueue: () => {
      if (activeSoloist?.isConnected()) queueManager.refresh();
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
        queueManager.refresh();
      }, 350);
      return { ok: true };
    },

    playQueueItem: (index) => {
      const item = get().queue[index];
      if (!item) return;
      set({ actionError: null });
      if (get().localActive) localPlayer?.jumpTo(index);
      else if (isDemoMode()) get().playTrackUri(item.uri ?? "");
      else if (activeSoloist?.isConnected()) queueManager.jumpTo(index);
    },

    removeFromQueue: (index) => {
      if (get().localActive) localPlayer?.removeAt(index);
      else if (activeSoloist?.isConnected()) queueManager.remove(index);
    },

    moveInQueue: (from, to) => {
      set({ actionError: null });
      if (get().localActive) localPlayer?.move(from, to);
      else if (activeSoloist?.isConnected()) void queueManager.move(from, to);
    },

    clearQueue: () => {
      if (get().localActive) localPlayer?.clearUpcoming();
    },

    undoQueueEdit: () => {
      if (get().localActive) localPlayer?.undo();
    },

    localUpNext: () => (get().localActive && localPlayer?.upNext()) || [],

    findSavedQueue: async () => {
      const bridge = getAndroidBridge();
      let offer: QueueOffer | null = null;
      if (bridge) {
        offer = JSON.parse(bridge.getQueueOfferJson?.() ?? "null") as QueueOffer | null;
      } else if (isMainWindow()) {
        const saved = await loadQueue();
        if (saved) offer = { track: saved.songs[saved.current], upcoming: saved.upcoming.length };
      }
      if (!get().localActive && !get().localHeld) set({ savedQueue: offer });
    },

    resumeSavedQueue: async () => {
      set({ savedQueue: null, actionError: null });
      if (getAndroidBridge()) {
        androidPlayer().resumeSaved();
        return;
      }
      const saved = await loadQueue();
      if (!saved) return;
      await libraryLoaded();
      const finder = new TrackFinder(useLibraryStore.getState().tracks);
      // Files opened without the library have to be opened again before they may play
      const others = saved.songs.filter((t) => !finder.find(t)).map((t) => t.path);
      const opened = others.length > 0 ? await invoke<LocalTrack[]>("load_local_media", { paths: others }).catch(() => []) : [];
      const byPath = new Map(opened.map((t) => [t.path, t]));
      const queue = updateSnapshot(saved, (song) => {
        const track = finder.find(song);
        return track ? (track.missing ? null : track) : byPath.get(song.path) ?? null;
      });
      if (!queue) {
        set({ actionError: "The songs from your last queue can't be found right now." });
        return;
      }
      const samePlace = queue.songs[queue.current].title === saved.songs[saved.current].title;
      const positionMs = samePlace ? readPosition(saved.songs[saved.current].path) : 0;
      const player = await takeOver();
      if (player instanceof LocalPlayer) player.restore(queue, positionMs);
      syncMediaOwner();
    },

    forgetSavedQueue: () => {
      set({ savedQueue: null });
      const bridge = getAndroidBridge();
      if (bridge) bridge.forgetSavedQueue?.();
      else forgetQueue();
    },

    pickLocalMedia: async (folder) => {
      try {
        const paths = await invoke<string[]>("pick_local_media", { folder });
        return paths.length > 0 ? await get().openLocalPaths(paths) : null;
      } catch (err) {
        return String(err);
      }
    },

    openLocalPaths: async (paths) => {
      if (!isMainWindow()) return null;
      try {
        const tracks = await invoke<LocalTrack[]>("load_local_media", { paths });
        if (tracks.length === 0) return "No supported audio files found.";
        await get().queueLocalTracks(tracks, "end");
        return null;
      } catch (err) {
        return String(err);
      }
    },

    playLocalTracks: async (tracks, options) => {
      if (!canPlayLocal() || tracks.length === 0) return;
      if (getAndroidBridge()) {
        // Android pauses other apps by itself, and the service reports back when it starts
        set({ actionError: null, localHeld: false });
        androidPlayer().play(tracks, options);
        return;
      }
      (await takeOver()).play(tracks, options);
      syncMediaOwner();
    },

    setSound: (next) => {
      sound = next;
      localPlayer?.setSound(next);
    },

    queueLocalTracks: async (tracks, where) => {
      if (!localPlayer || !(get().localActive || get().localHeld)) {
        await get().playLocalTracks(tracks);
      } else if (where === "next") {
        localPlayer.playNext(tracks);
      } else {
        localPlayer.append(tracks);
      }
    },

    resumeLocal: () => {
      if (get().localHeld) localPlayer?.toggle();
    },

    stopLocal: () => {
      if (getAndroidBridge()) {
        localPlayer?.stop();
        return;
      }
      if (!get().localActive) return;
      set({ localActive: false });
      localPlayer?.stop();
      localCovers.clear();
      returnToOtherSource();
      syncMediaOwner();
      mirrorLocalState(true);
    },

    playTrackUri: (uri) => {
      if (isDemoMode()) {
        const idx = DEMO_TRACKS.findIndex((d) => d.uri === uri);
        if (idx >= 0) {
          const cur = DEMO_TRACKS[idx];
          const toComp = (d: DemoTrack): CompanionTrack => ({
            id: d.id,
            uri: d.uri,
            title: d.title,
            artist: d.artist,
            album: d.album,
            coverUrl: d.coverUrl,
            durationMs: d.durationMs,
            spotifySearchUrl: `https://open.spotify.com/search/${encodeURIComponent(`${d.title} ${d.artist}`)}`,
          });
          set({
            track: toComp(cur),
            isPlaying: true,
            progressMs: 0,
            progressUpdatedAt: Date.now(),
            sourceLabel: cur.sourceApp,
            queue: Array.from({ length: DEMO_TRACKS.length - 1 }, (_, k) =>
              toComp(DEMO_TRACKS[(idx + 1 + k) % DEMO_TRACKS.length])
            ),
          });
        }
        return;
      }
      if (!uri || !activeSoloist?.isConnected()) return;
      activeSoloist.sendCommand("play", { uri });
    },
  };
});
