import { emit, invoke, listen } from "@/lib/ipc";
import { create } from "zustand";
import { DEMO_TRACKS, type DemoTrack } from "@/lib/demo/demoData";
import { DEMO_QUEUE } from "@/lib/demo/demoLibrary";
import { followDemoSound } from "@/lib/demo/demoSound";
import { AndroidPlayer, canPlayOnAndroid } from "@/lib/local/androidPlayer";
import { loadLocalCover } from "@/lib/local/covers";
import { playAlong } from "@/lib/local/playAlong";
import { LocalPlayer } from "@/lib/local/localPlayer";
import type { BarDealer } from "@/lib/local/barDealer";
import type { BuildHand } from "@/lib/local/buildHand";
import type { PadBoard } from "@/lib/local/padBoard";
import type { PlayAlong } from "@/lib/local/playAlong";
import type { TwoDecks } from "@/lib/local/twoDecks";
import type { WordBoard } from "@/lib/local/wordBoard";
import { type Effects, type HoldEffect, NO_EFFECTS } from "@/lib/local/effects";
import { DEFAULT_SOUND, type SoundSettings } from "@/lib/local/sound";
import type { SoundRack } from "@/lib/local/soundRack";
import { everyTrack } from "@/lib/local/hiddenCopies";
import { TrackFinder } from "@/lib/local/playlists";
import { forgetQueue, loadQueue, type QueueOffer, readPosition, updateSnapshot } from "@/lib/local/savedQueue";
import type { LocalPlayerApi, LocalPlayerState, LocalTrack, PlayOptions } from "@/lib/local/types";
import { ConnectionWatch, fetchWithin } from "@/lib/companion/connection";
import { keep } from "@/lib/keep";
import { changes, keepItem, keepList } from "@/lib/keepSame";
import { type ComputerLyrics, fetchComputerLyrics } from "@/lib/lyrics/computerLyrics";
import { canPlayLocal, getAndroidBridge, isDemoMode, isMainWindow, isTauriRuntime } from "@/lib/runtime";
import {
  SoloistClient,
  type SoloistConnectionStatus,
  type SoloistParsedTrack,
} from "@/lib/soloist/soloistClient";
import { followVolume, UNMUTE_VOLUME } from "@/lib/companion/volume";
import { VolumeHold } from "@/lib/soloist/volumeHold";
import { SoloistQueueManager } from "@/lib/soloist/queueManager";
import { isServerPath, readServerPath } from "@/lib/server/serverSong";
import { smallCover } from "@/lib/smallCover";
import { useLibraryStore } from "@/store/libraryStore";
import { useServerStore } from "@/store/serverStore";
import { nameSongs, QUEUE_MESSAGE, useMessageStore } from "@/store/messageStore";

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
export function libraryLoaded(): Promise<void> {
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

/** Null for a song that isn't from a music server. */
function serverLabel(path: string): string | null {
  const on = readServerPath(path)?.server;
  if (!on) return null;
  const { server, guest } = useServerStore.getState();
  return on === guest?.key && on !== server?.key ? "A friend's music server" : server?.name ?? "Music server";
}
/** Rows sent to the queue panel. Everything after them still plays. */
const LOCAL_QUEUE_ROWS = 50;

let localPlayer: LocalPlayerApi | null = null;
let sound = DEFAULT_SOUND;
let effects = NO_EFFECTS;
let rise = 1;
const localCovers = new Map<string, string>();
let lastMirroredTrack: CompanionTrack | null | undefined;
let lastMirroredNext: string | undefined;
let lastMirrorAt = 0;

let activeSoloist: SoloistClient | null = null;
let lastVolumeSentAt = 0;
let volumeIgnoreEchoUntil = 0;
/** After a tap on play or pause, another app needs a moment before it says the same. */
let playIgnoreEchoUntil = 0;
const PLAY_ECHO_MS = 1000;
/** Android: asks the other app again shortly after a tap, so what it did shows sooner. */
let lookSoon = () => {};
/** While someone drags along the song, position reports wait in `real` so they can't pull the slider back. */
const scrub = { pointerDown: false, dragging: false, trackId: "" as string | undefined, real: { ms: 0, at: 0 } };

/** A position the player reported. */
function arrived(ms: number, at: number, sameTrack: boolean) {
  if (!sameTrack) scrub.dragging = false;
  if (!scrub.dragging) return { progressMs: ms, progressUpdatedAt: at, authoritativeSyncAt: at };
  scrub.real = { ms, at };
  return {};
}
let volumePendingTimer = 0;
let lastMediaOwner = "";
/** Mini window: true while the main window has Spotify silenced to skip a track. */
let mainHoldsVolume = false;
/** The main window is in a Jam, which decides what its buttons do. Other windows, the tray and phones ask it then. */
let mainInJam = false;
const JAM_ACTIONS: ControlCommand["action"][] = ["toggle_play", "next", "previous", "seek"];
let ownJam = false;

/** Called by the main window's Jam when it takes over the controls and when it gives them back. */
export function shareJam(on: boolean) {
  ownJam = on;
  getAndroidBridge()?.setJamButtons?.(on);
  if (!isMainWindow()) return;
  emit("glint-jam", on).catch(() => {});
  invoke("set_in_jam", { on }).catch(() => {});
}
/** Survives a crash or lost connection, so Spotify is never left silent. */
const HELD_VOLUME_KEY = "glint_held_volume";
/** How often to ask Android what's playing. */
const POLL_MS = 600;
const HIDDEN_POLL_MS = 10_000;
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
  /** False until someone has said how loud it is. The number is a guess before that. */
  volumeKnown: boolean;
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
  /** Whether Small surprises are on in Glint on the computer. Only other screens have to ask. */
  computerSurprises: boolean;
  /** Web player: the computer doesn't answer right now. */
  connectionLost: boolean;
  actionError: string | null;
  androidNeedsPermission: boolean;
  /** A player has answered, so no track means that nothing is playing. */
  playerHeard: boolean;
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
  /**
   * Shows a song that doesn't exist, as if another app played it, until it's called with null. For the dev tools, which
   * keep it out of the history. `ended` is called when someone plays a real one meanwhile.
   */
  pretendSong: (song: NativeMediaState | null, then?: { skip: (by: number) => void; ended: () => void }) => void;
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
  /** For Glint's own player, also while Android's is still starting. */
  setLocalRepeat: (mode: RepeatMode) => void;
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
  /** Undo no longer goes back to an earlier queue. */
  forgetLastQueues: () => void;
  /** The library song that's playing, or null when something else is. */
  localPlaying: () => LocalTrack | null;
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
  /** The same for songs that take a while to load. Does nothing when something else was picked in the meantime. */
  playWhenLoaded: (load: () => Promise<LocalTrack[]>, options?: PlayOptions) => Promise<void>;
  setSound: (sound: SoundSettings) => void;
  /** Use `effectsStore` instead, which also remembers what's on. */
  setEffects: (effects: Effects) => void;
  /** Speed and volume on top of what's set. 1 and 1 is normal. */
  conduct: (speed: number, level: number) => void;
  /** Part of the volume of Glint's own songs, for the alarm. Also for a player that isn't there yet. */
  setLocalRise: (level: number) => void;
  localHeard: () => boolean;
  holdEffect: (effect: HoldEffect | null) => void;
  /** Someone may turn the song back or build it up soon, so it's read already. */
  readAhead: (expected: boolean) => void;
  /** The build-up, and what's known about the song ahead. Null while something else plays. */
  builds: () => BuildHand | null;
  setLocalBpm: (bpm: number | null) => void;
  /** Where Glint's own music goes through, for meters. Null when there are no effects. */
  soundRack: () => SoundRack | null;
  /** Pieces of the song to play by hand. Null while something else plays. */
  pads: () => PadBoard | null;
  /** The song's bars, to play them in another order. Null while something else plays. */
  bars: () => BarDealer | null;
  /** An instrument to play along with the song, or without one. Null on phones and in other windows. */
  along: () => PlayAlong | null;
  /** Plays sung words of the song. Null while something else plays. */
  words: () => WordBoard | null;
  /** Two records to mix by hand. Null while something else plays. */
  decks: () => TwoDecks | null;
  /** Which step of the bar the step gate is at. Null while it's off. */
  gateStep: () => number | null;
  /** Lets meters see Glint's own music without listening to the whole computer. False when that isn't possible. */
  openSoundRack: () => boolean;
  /** Adds songs to the queue, or plays them when nothing local is loaded and then returns false. */
  queueLocalTracks: (tracks: LocalTrack[], where: "next" | "end") => Promise<boolean>;
  /** Fades out Glint's own music on desktop for the sleep timer. The volume itself stays, and is back for the next play. */
  fadeLocal: (ms: number, onStop: () => void) => void;
  /** Brings the sound back when the sleep timer was turned off or moved. */
  endFade: () => void;
  resumeLocal: () => void;
  openLocalPaths: (paths: string[]) => Promise<string | null>;
  stopLocal: () => void;
}

/** Whether playing these leaves out songs that were still to come. */
function losesSongs(before: LocalPlayerState | undefined, tracks: LocalTrack[]): boolean {
  if (!before?.current) return false;
  const paths = new Set(tracks.map((t) => t.path));
  const waiting = before.repeat === "context" ? [...before.history, ...before.upcoming] : before.upcoming;
  return waiting.some((t) => !paths.has(t.path));
}

const NEXT_REPEAT: Record<RepeatMode, RepeatMode> = {
  off: "context",
  context: "track",
  track: "off",
};

/** Whether something is playing that lets Glint shuffle and repeat: its own songs, or Spotify through Soloist. */
export const canShuffleAndRepeat = (s: Pick<PlayerStore, "localActive" | "soloistStatus">) =>
  s.localActive || s.soloistStatus === "connected";

/** What to tell someone when another app couldn't be controlled. The system's own words for "nothing plays" don't help. */
function playerError(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return text.includes("No active media session") ? "Nothing is playing yet. Start a song in another app, or choose one in Library." : text;
}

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
        ...(s.localActive && { own: true }),
      },
    }).catch(() => {});
  };

  const setChanged = (patch: Partial<PlayerStore>) => {
    if (changes(get(), patch)) set(patch);
  };

  /** What the dev tools play instead of a real song, and what was there before. Null almost always. */
  let madeUp: { before: Partial<PlayerStore>; playing: boolean; skip: (by: number) => void; ended: () => void } | null = null;

  const applyNativeState = (native: NativeMediaState) => {
    if (madeUp || get().localActive) return;
    // When Spotify Soloist is actively connected and providing a track, prefer Soloist
    if (get().soloistStatus === "connected" && get().track) return;
    showNativeState(native);
  };

  const showNativeState = (native: NativeMediaState) => {
    if (!native.active || !native.title) {
      setChanged({ track: null, isPlaying: false, sourceLabel: "Waiting for media...", playerHeard: true });
      return;
    }

    const id = makeTrackId(native.title, native.artist);
    const track: CompanionTrack = {
      id,
      title: native.title,
      artist: native.artist || "Unknown Artist",
      album: native.album || "",
      coverUrl: smallCover(native.coverDataUrl, (coverUrl) => {
        const { track: shown, localActive } = get();
        if (!localActive && shown?.id === id) set({ track: { ...shown, coverUrl } });
      }),
      // 0 for streams, which have no length
      durationMs: native.durationMs || 0,
      spotifySearchUrl: `https://open.spotify.com/search/${encodeURIComponent(
        `${native.title} ${native.artist}`
      )}`,
    };

    const speed = native.speed ?? 1;
    if (speed !== get().speed) set({ speed });
    const prev = get();
    const sameTrack = prev.track?.id === track.id && lastNativeTrackId === track.id;
    if (sameTrack && native.isPlaying !== prev.isPlaying && Date.now() < playIgnoreEchoUntil) return;
    const rawPosUnchanged = sameTrack && native.positionMs === lastNativeRawPosMs;
    lastNativeTrackId = track.id;
    lastNativeRawPosMs = native.positionMs;

    // Windows SMTC often keeps reporting a stale timeline position while playing;
    // avoid resetting progressMs when the raw position hasn't changed so lyrics never loop/snap back.
    if (sameTrack && rawPosUnchanged && native.isPlaying && prev.isPlaying) {
      setChanged({
        track: keepItem(prev.track, { ...track, coverUrl: track.coverUrl ?? prev.track?.coverUrl ?? null }),
        sourceLabel: formatSourceApp(native.sourceApp),
      });
      return;
    }

    const now = Date.now();
    // A paused song that hasn't moved is no news
    const rests = sameTrack && !native.isPlaying && !prev.isPlaying && native.positionMs === prev.progressMs;
    setChanged({
      track: keepItem(prev.track, track),
      isPlaying: native.isPlaying,
      ...(rests ? {} : arrived(native.positionMs, now, sameTrack)),
      sourceLabel: formatSourceApp(native.sourceApp),
    });
  };

  /** Letting go without seeking, such as back where the drag began, returns to where the song is by now. */
  const endScrub = () => {
    scrub.pointerDown = false;
    if (!scrub.dragging) return;
    scrub.dragging = false;
    const now = Date.now();
    const { isPlaying, speed, track } = get();
    if (track?.id !== scrub.trackId) return;
    const ms = scrub.real.ms + (isPlaying ? (now - scrub.real.at) * speed : 0);
    set({ progressMs: track?.durationMs ? Math.min(ms, track.durationMs) : ms, progressUpdatedAt: now, authoritativeSyncAt: now });
  };
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("pointerdown", () => (scrub.pointerDown = true), true);
    // Sliders seek while handling these, which comes first
    for (const name of ["pointerup", "pointercancel", "blur"]) window.addEventListener(name, endScrub);
  }

  /** Counts everything that was picked to play, so a slow answer can't take over from what was picked after it. */
  let picks = 0;
  /** Which of those is the queue from last time, while it's on its way. */
  let resuming = 0;

  /** Its Undo would take back something else, or nothing. */
  const forgetQueueMessage = () => useMessageStore.getState().dismiss(QUEUE_MESSAGE);

  const pushVolume = (v: number) => {
    if (madeUp || controlLocal({ action: "set_volume", volume: v }) || isDemoMode()) return;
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
    if (mainInJam && JAM_ACTIONS.includes(cmd.action)) {
      emit("glint-control", cmd).catch(() => {});
      return true;
    }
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
    const rests = sameTrack && !s.isPlaying && !prev.isPlaying && s.positionMs === prev.progressMs;
    setChanged({
      track: sameTrack ? prev.track : next,
      queue: keepList(prev.queue, upcoming.map((t) => localToCompanion(t))),
      previousTracks: keepList(prev.previousTracks, s.recent.map((t) => localToCompanion(t))),
      isPlaying: s.isPlaying,
      shuffle: s.shuffle,
      repeat: s.repeat,
      canUndoQueue: s.canUndo,
      savedQueue: null,
      volumePercent: s.volume,
      volumeKnown: true,
      speed: s.speed,
      ...(rests ? {} : arrived(s.positionMs, now, sameTrack)),
      sourceLabel: serverLabel(s.current.path) ?? LOCAL_SOURCE_LABEL,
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
    const held = playback.active && !playback.isPlaying && (get().localHeld || otherAppPlaying);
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
    if (madeUp) {
      // Someone plays a real song, so that's what counts now
      const { ended } = madeUp;
      madeUp.playing = false;
      ended();
    }
    if (!get().localActive && get().isPlaying) await get().togglePlay();
    if (!localPlayer) {
      const player = new LocalPlayer({
        onChange: applyLocalState,
        onError: (actionError) => set({ actionError }),
        onNotice: (message) => void useMessageStore.getState().show(message),
        onNext: () => void get().nextTrack(),
        onPrevious: () => void get().previousTrack(),
        onSeek: (positionMs) => void get().seek(positionMs),
      });
      if (isDemoMode()) followDemoSound((muted) => player.setMuted(muted));
      localPlayer = player;
    }
    localPlayer.setSound(sound);
    localPlayer.setEffects?.(effects);
    localPlayer.setRise?.(rise);
    set({ localActive: true, savedQueue: null, actionError: null });
    return localPlayer;
  };

  /** The web demo's song from another app. */
  const showDemoApp = () => {
    const [track, ...queue] = DEMO_TRACKS.map((d): CompanionTrack => ({
      id: d.id,
      uri: d.uri,
      title: d.title,
      artist: d.artist,
      album: d.album,
      coverUrl: d.coverUrl,
      durationMs: d.durationMs,
      spotifySearchUrl: `https://open.spotify.com/search/${encodeURIComponent(`${d.title} ${d.artist}`)}`,
    }));
    set({
      track,
      isPlaying: true,
      progressMs: 0,
      progressUpdatedAt: Date.now(),
      sourceLabel: DEMO_TRACKS[0].sourceApp,
      soloistStatus: "connected",
      queue,
      previousTracks: queue.slice(-1),
      actionError: null,
    });
  };

  /** Shows whatever Soloist or the system is playing after local playback ends. */
  const returnToOtherSource = () => {
    forgetQueueMessage();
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
    if (isDemoMode()) return showDemoApp();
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

  /** Opens the queue from last time, unless something else is wanted by then. */
  const resumeQueue = async (stillWanted: () => boolean) => {
    const saved = await loadQueue();
    if (!saved) return;
    await Promise.all([libraryLoaded(), useServerStore.getState().init()]);
    const finder = new TrackFinder(everyTrack(useLibraryStore.getState()), useServerStore.getState().server?.key);
    // Files opened without the library have to be opened again before they may play
    const others = saved.songs.filter((t) => !finder.find(t) && !isServerPath(t.path)).map((t) => t.path);
    const opened = others.length > 0 ? await invoke<LocalTrack[]>("load_local_media", { paths: others }).catch(() => []) : [];
    const byPath = new Map(opened.map((t) => [t.path, t]));
    const queue = updateSnapshot(saved, (song) => {
      const track = finder.find(song);
      return track ? (track.missing ? null : track) : byPath.get(song.path) ?? null;
    });
    // Something else was picked while the library loaded
    if (!stillWanted()) return;
    if (!queue) {
      set({ actionError: "The songs from your last queue can't be found right now." });
      return;
    }
    const samePlace = queue.songs[queue.current].title === saved.songs[saved.current].title;
    const positionMs = samePlace ? readPosition(saved.songs[saved.current].path) : 0;
    const player = await takeOver();
    if (player instanceof LocalPlayer) player.restore(queue, positionMs);
    syncMediaOwner();
  };

  /** Connects the main and mini windows. Returns a cleanup function. */
  const linkWindows = () => {
    const pending = isMainWindow()
      ? [
          listen<ControlCommand>("glint-control", (e) => runControl(e.payload)),
          listen("glint-local-request", () => {
            if (get().localActive) mirrorLocalState(true);
            if (ownJam) emit("glint-jam", true).catch(() => {});
          }),
        ]
      : [
          listen<boolean>("glint-volume-hold", (e) => {
            mainHoldsVolume = e.payload;
            volumeIgnoreEchoUntil = Date.now() + 1000;
          }),
          listen<boolean>("glint-jam", (e) => {
            mainInJam = e.payload;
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
      if (clamped !== get().volumePercent || !get().volumeKnown) set({ volumePercent: clamped, volumeKnown: true });
    } catch {
      // volume is unavailable on this platform
    }
  };

  /** Tells the Rust side who controls playback, so its OS media watcher does not overwrite it. */
  const syncMediaOwner = () => {
    if (!isMainWindow()) return;
    // Other screens then show what this window says
    const owner = get().localActive || madeUp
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
    save: (v) => void keep(HELD_VOLUME_KEY, v === null ? null : String(v)),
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
    volumeKnown: isDemoMode(),
    previousVolume: UNMUTE_VOLUME,
    sourceLabel: isTauriRuntime() ? "Listening for OS Media..." : "Browser Preview",
    isNativeBridge: isTauriRuntime(),
    serverPort: 4190,
    soloistStatus: "disconnected",
    soloistError: null,
    currentLyric: "",
    nextLyric: "",
    computerLyrics: undefined,
    computerSurprises: false,
    connectionLost: false,
    actionError: null,
    androidNeedsPermission: false,
    playerHeard: false,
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
          if (madeUp) return;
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
            Object.assign(patch, arrived(snap.positionMs, Date.now(), !patch.track || patch.track.id === get().track?.id));
          }
          if (
            snap.volume !== undefined &&
            !volumeHold.handleReport(snap.volume) &&
            !mainHoldsVolume &&
            Date.now() >= volumeIgnoreEchoUntil
          ) {
            patch.volumePercent = snap.volume;
            patch.volumeKnown = true;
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
        if (!get().track) {
          showDemoApp();
          // The Library's songs can be heard with every effect
          void get().playLocalTracks(DEMO_QUEUE, { shuffle: false });
        }
        return () => {};
      }

      // Standalone Android app: poll native Android MediaSessionManager bridge directly
      const androidBridge = getAndroidBridge();
      if (androidBridge) {
        let cancelled = false;
        let cover: { key: number; url: string | null } = { key: 0, url: null };
        const pollAndroid = () => {
          if (cancelled || madeUp) return;
          try {
            const parsed = JSON.parse(androidBridge.getMediaSessionJson(cover.key)) as NativeMediaState & {
              hasPermission?: boolean;
              volumePercent?: number;
              coverKey?: number;
            };
            // The picture only comes along when it's a new one
            if (parsed.coverKey === cover.key) parsed.coverDataUrl = cover.url;
            else if (parsed.coverKey !== undefined) cover = { key: parsed.coverKey, url: parsed.coverDataUrl };
            const needsPerm = parsed.hasPermission === false;
            if (get().androidNeedsPermission !== needsPerm) {
              set({ androidNeedsPermission: needsPerm });
            }
            if (
              typeof parsed.volumePercent === "number" &&
              Date.now() > volumeIgnoreEchoUntil &&
              (parsed.volumePercent !== get().volumePercent || !get().volumeKnown)
            ) {
              set({ volumePercent: parsed.volumePercent, volumeKnown: true });
            }
            if (canPlayOnAndroid()) {
              syncAndroidPlayer(Boolean(parsed.isPlaying));
              if (get().localActive) return;
            }
            if (needsPerm) {
              setChanged({ track: null, isPlaying: false, sourceLabel: "Media Access Needed", playerHeard: true });
              return;
            }
            applyNativeState(parsed);
          } catch {
            // ignore transient bridge errors
          }
        };
        // During a Jam, the lock screen's and headphones' buttons do what the ones in Glint do
        const onButton = (e: Event) => {
          const { action, positionMs } = (e as CustomEvent<{ action: string; positionMs: number }>).detail;
          if (action === "next") void get().nextTrack();
          else if (action === "previous") void get().previousTrack();
          else if (action === "seek") void get().seek(positionMs);
        };
        let timer = 0;
        // Slower while nobody sees it, but not never: the listening history counts plays from other apps too
        const follow = () => {
          window.clearInterval(timer);
          pollAndroid();
          timer = window.setInterval(pollAndroid, document.hidden ? HIDDEN_POLL_MS : POLL_MS);
        };
        follow();
        document.addEventListener("visibilitychange", follow);
        window.addEventListener("glint-local-playback", pollAndroid);
        window.addEventListener("glint-media-button", onButton);
        lookSoon = () => [150, 400].forEach((ms) => window.setTimeout(pollAndroid, ms));
        return () => {
          cancelled = true;
          lookSoon = () => {};
          window.clearInterval(timer);
          document.removeEventListener("visibilitychange", follow);
          window.removeEventListener("glint-local-playback", pollAndroid);
          window.removeEventListener("glint-media-button", onButton);
        };
      }

      if (!isTauriRuntime()) {
        // Standalone webview / LAN mode: bridge live state from Glint Desktop's local HTTP server
        const host = typeof window !== "undefined" ? window.location.hostname || "127.0.0.1" : "127.0.0.1";
        const port = get().serverPort || 4190;
        const baseUrl = `http://${host}:${port}`;
        let cancelled = false;
        let lyricsVersion: number | undefined;
        let hadLyric = false;
        let asking = false;
        const connection = new ConnectionWatch((connectionLost) => {
          // Nobody knows if the song still plays, so it stops moving until the next answer
          if (connectionLost && get().soloistStatus !== "connected") set({ connectionLost, isPlaying: false });
          else set({ connectionLost });
        });

        const pollCompanion = async () => {
          if (cancelled || asking) return;
          asking = true;
          const askedAt = Date.now();
          try {
            const res = await fetchWithin(3000, `${baseUrl}/api/state`);
            connection.answered();
            // This device was removed, so the server now has the page to pair it again
            if (res.status === 401) window.location.reload();
            if (!res.ok || cancelled) return;
            const data = (await res.json()) as {
              media?: NativeMediaState;
              currentLyric?: string;
              nextLyric?: string;
              lyricsVersion?: number;
              volume?: number;
              surprises?: boolean;
            };
            const surprises = data.surprises === true;
            if (surprises !== get().computerSurprises) set({ computerSurprises: surprises });
            const volume = followVolume(get(), data.volume, askedAt, volumeIgnoreEchoUntil);
            if (volume) set(volume);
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
            // Only clears what came from the computer, since this page can follow the lyrics by itself
            const hasLyric = Boolean(data.currentLyric || data.nextLyric);
            if (hasLyric || hadLyric) get().setLiveLyrics(data.currentLyric ?? "", data.nextLyric ?? "");
            hadLyric = hasLyric;
          } catch {
            // companion server unreachable
            if (!cancelled) connection.missed();
          } finally {
            asking = false;
          }
        };
        // Phones stop pages in the background, so ask right away when they come back
        const onReturn = () => {
          if (!document.hidden) void pollCompanion();
        };

        void pollCompanion();
        const id = window.setInterval(() => void pollCompanion(), 1000);
        document.addEventListener("visibilitychange", onReturn);
        window.addEventListener("online", onReturn);
        return () => {
          cancelled = true;
          window.clearInterval(id);
          document.removeEventListener("visibilitychange", onReturn);
          window.removeEventListener("online", onReturn);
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
      if (!isPlaying || !track || scrub.dragging) return;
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
        progressMs: track.durationMs > 0 ? Math.min(nextPos, track.durationMs) : nextPos,
        progressUpdatedAt: now,
      });
    },

    setVolumePreview: (volumePercent) => {
      const clamped = Math.max(0, Math.min(100, Math.round(volumePercent)));
      if (get().volumePercent === clamped) return;
      const now = Date.now();
      volumeIgnoreEchoUntil = now + 450;
      set({ volumePercent: clamped, volumeKnown: true });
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
      if (scrub.pointerDown && !scrub.dragging) {
        const { progressMs, progressUpdatedAt, track } = get();
        scrub.dragging = true;
        scrub.trackId = track?.id;
        scrub.real = { ms: progressMs, at: progressUpdatedAt };
      }
      set({ progressMs: positionMs, progressUpdatedAt: Date.now() });
    },

    toggleMute: () => {
      const { volumePercent, volumeKnown, previousVolume } = get();
      const target = volumePercent > 0 ? 0 : previousVolume > 0 ? previousVolume : UNMUTE_VOLUME;
      if (volumePercent > 0 && volumeKnown) set({ previousVolume: volumePercent });
      get().setVolume(target);
    },

    pretendSong: (song, { skip, ended } = { skip: () => {}, ended: () => {} }) => {
      if (!song) {
        if (!madeUp) return;
        const { before, playing } = madeUp;
        madeUp = null;
        set(before);
        lastNativeTrackId = "";
        if (before.localActive && localPlayer) {
          applyLocalState(localPlayer.state());
          if (playing) localPlayer.toggle();
        } else void get().syncNativeSession();
        syncMediaOwner();
        return pushSoloistStateToRustServer();
      }
      if (!madeUp) {
        const { track, queue, previousTracks, isPlaying, progressMs, sourceLabel, localActive, speed, shuffle, repeat, actionError, soloistStatus } = get();
        if (localActive && isPlaying) localPlayer?.toggle();
        madeUp = {
          before: { track, queue, previousTracks, isPlaying: isPlaying && !localActive, progressMs, progressUpdatedAt: Date.now(), sourceLabel, localActive, speed, shuffle, repeat, actionError, soloistStatus },
          playing: isPlaying, skip, ended,
        };
        set({ localActive: false, queue: [], previousTracks: [], soloistStatus: "disconnected" });
        syncMediaOwner();
      }
      showNativeState(song);
      if (isMainWindow()) emit("media-session-update", song).catch(() => {});
      pushSoloistStateToRustServer();
    },

    togglePlay: async () => {
      if (madeUp) return set({ isPlaying: !get().isPlaying, progressUpdatedAt: Date.now() });
      if (controlLocal({ action: "toggle_play" })) return;
      // With nothing else to play, carry on where the last queue stopped
      if (!get().track && get().savedQueue) return get().resumeSavedQueue();
      // Pressed twice, it would go to another app
      if (resuming) return;
      const nextPlaying = !get().isPlaying;
      // Without a song nothing is sure to start, so the button waits until something does
      if (get().track) set({ isPlaying: nextPlaying, progressUpdatedAt: Date.now() });

      if (isDemoMode()) return;

      const androidBridge = getAndroidBridge();
      if (androidBridge) {
        playIgnoreEchoUntil = Date.now() + PLAY_ECHO_MS;
        androidBridge.togglePlay();
        lookSoon();
        return;
      }

      if (activeSoloist?.isConnected()) {
        activeSoloist.sendCommand(nextPlaying ? "play" : "pause");
        return;
      }

      if (!isTauriRuntime()) {
        playIgnoreEchoUntil = Date.now() + PLAY_ECHO_MS;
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
        if (get().isPlaying === nextPlaying) set({ isPlaying: !nextPlaying });
        set({ actionError: playerError(err) });
      }
    },

    nextTrack: async () => {
      if (madeUp) return madeUp.skip(1);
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
        lookSoon();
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
        set({ actionError: playerError(err) });
      }
    },

    previousTrack: async () => {
      if (madeUp) return madeUp.skip(-1);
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
        lookSoon();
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
        set({ actionError: playerError(err) });
      }
    },

    seek: async (positionMs) => {
      const clamped = Math.max(0, Math.floor(positionMs));
      const now = Date.now();
      scrub.dragging = false;
      set({ progressMs: clamped, progressUpdatedAt: now, authoritativeSyncAt: now });
      if (madeUp || controlLocal({ action: "seek", positionMs: clamped }) || isDemoMode()) return;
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
      set({ volumePercent: clamped, volumeKnown: true, ...(clamped > 0 ? { previousVolume: clamped } : {}) });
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

    setLocalRepeat: (mode) => localPlayer?.setRepeat(mode),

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
      picks++;
      set({ actionError: null });
      if (get().localActive) localPlayer?.jumpTo(index);
      else if (isDemoMode()) get().playTrackUri(item.uri ?? "");
      else if (activeSoloist?.isConnected()) queueManager.jumpTo(index);
    },

    removeFromQueue: (index) => {
      forgetQueueMessage();
      if (get().localActive) localPlayer?.removeAt(index);
      else if (activeSoloist?.isConnected()) queueManager.remove(index);
    },

    moveInQueue: (from, to) => {
      forgetQueueMessage();
      set({ actionError: null });
      if (get().localActive) localPlayer?.move(from, to);
      else if (activeSoloist?.isConnected()) void queueManager.move(from, to);
    },

    clearQueue: () => {
      forgetQueueMessage();
      if (get().localActive) localPlayer?.clearUpcoming();
    },

    undoQueueEdit: () => {
      forgetQueueMessage();
      if (get().localActive) localPlayer?.undo();
    },

    forgetLastQueues: () => {
      forgetQueueMessage();
      localPlayer?.forgetLastQueues();
    },

    localUpNext: () => (get().localActive && localPlayer?.upNext()) || [],
    localPlaying: () => (get().localActive && localPlayer?.state().current) || null,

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
      const pick = ++picks;
      resuming = pick;
      try {
        await resumeQueue(() => pick === picks);
      } finally {
        if (resuming === pick) resuming = 0;
      }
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
        if (await get().queueLocalTracks(tracks, "end")) useMessageStore.getState().show(`Added ${nameSongs(tracks)} to the queue`);
        return null;
      } catch (err) {
        return String(err);
      }
    },

    playLocalTracks: async (tracks, options) => {
      if (!canPlayLocal() || tracks.length === 0) return;
      picks++;
      forgetQueueMessage();
      if (options?.undo !== false && losesSongs(localPlayer?.state(), tracks)) {
        const { startIndex } = options ?? {};
        const name = nameSongs(startIndex === undefined ? tracks : [tracks[startIndex]]);
        useMessageStore.getState().show(`Playing ${name} instead of your queue`, { about: QUEUE_MESSAGE, undo: get().undoQueueEdit });
      }
      if (getAndroidBridge()) {
        // Android pauses other apps by itself, and the service reports back when it starts
        set({ actionError: null, localHeld: false });
        androidPlayer().play(tracks, options);
        return;
      }
      (await takeOver()).play(tracks, options);
      syncMediaOwner();
    },

    playWhenLoaded: async (load, options) => {
      const pick = ++picks;
      const tracks = await load();
      if (pick === picks) await get().playLocalTracks(tracks, options);
    },

    setSound: (next) => {
      sound = next;
      localPlayer?.setSound(next);
    },
    setEffects: (next) => {
      effects = next;
      localPlayer?.setEffects?.(next);
    },
    conduct: (speed, level) => localPlayer?.conduct?.(speed, level),
    setLocalRise: (level) => {
      rise = level;
      localPlayer?.setRise?.(level);
    },
    localHeard: () => get().localActive && localPlayer?.isHeard?.() === true,
    holdEffect: (effect) => localPlayer?.hold?.(effect),
    readAhead: (expected) => localPlayer?.readAhead?.(expected),
    builds: () => (get().localActive && localPlayer?.builds) || null,
    setLocalBpm: (bpm) => localPlayer?.setBpm?.(bpm),
    soundRack: () => (get().localActive && localPlayer?.soundRack?.()) || null,
    pads: () => (get().localActive && localPlayer?.pads) || null,
    bars: () => (get().localActive && localPlayer?.bars) || null,
    along: () => (getAndroidBridge() || !canPlayLocal() ? null : playAlong),
    words: () => (get().localActive && localPlayer?.words) || null,
    decks: () => (get().localActive && localPlayer?.decks) || null,
    gateStep: () => (get().localActive ? localPlayer?.gate?.step ?? null : null),
    openSoundRack: () => {
      if (get().localActive) localPlayer?.openRack?.();
      return get().soundRack() !== null;
    },

    queueLocalTracks: async (tracks, where) => {
      if (!localPlayer || !(get().localActive || get().localHeld)) {
        await get().playLocalTracks(tracks);
        return false;
      }
      if (where === "next") localPlayer.playNext(tracks);
      else localPlayer.append(tracks);
      return true;
    },

    fadeLocal: (ms, onStop) => {
      if (get().localActive) localPlayer?.fadeOut?.(ms, onStop);
    },
    endFade: () => localPlayer?.endFade?.(),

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
      picks++;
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
