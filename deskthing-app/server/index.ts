import { DeskThing } from "@deskthing/server";
import { DESKTHING_EVENTS, SETTING_TYPES, SongAbilities } from "@deskthing/types";
import WebSocket from "ws";

export interface LyricLine {
  timeMs: number;
  text: string;
}

export interface DeskThingTrack {
  id: string;
  uri: string;
  title: string;
  artist: string;
  album: string;
  coverUrl: string | null;
  durationMs: number;
}

export type UiStyle =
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

const VALID_UI_STYLES = new Set<UiStyle>([
  "classic",
  "glass",
  "material",
  "liquid",
  "hardware",
  "brutalist",
  "neumorphic",
  "hifi",
  "swiss",
  "fluent",
]);

function isValidUiStyle(v: unknown): v is UiStyle {
  return typeof v === "string" && VALID_UI_STYLES.has(v as UiStyle);
}
export type WidgetLayout = "classic-deck" | "split-karaoke" | "pill-player" | "big-art" | "vinyl-card";
export type CoverShape = "rounded" | "square" | "squircle" | "circle" | "vinyl";
export type AnimationPreset = "expressive" | "smooth" | "minimal";
export type IdleIndicator = "ellipsis" | "eq";

export interface GlintDeskThingState {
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

const LRC_LINE_REGEX = /^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/;

function parseSyncedLrc(lrc: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const rawLine of lrc.split(/\r?\n/)) {
    const match = rawLine.trim().match(LRC_LINE_REGEX);
    if (!match) continue;
    const minutes = Number(match[1]);
    const seconds = Number(match[2]);
    const fracStr = match[3] ?? "0";
    const ms =
      fracStr.length === 1
        ? Number(fracStr) * 100
        : fracStr.length === 2
        ? Number(fracStr) * 10
        : Number(fracStr.slice(0, 3));
    const timeMs = minutes * 60_000 + seconds * 1000 + ms;
    const text = match[4].trim();
    lines.push({ timeMs, text: text || "♪" });
  }
  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

function extractEntityName(entity: any): string {
  if (!entity) return "";
  if (typeof entity === "string") return entity;
  return (
    entity.decorations?.identity?.title ??
    entity.decorations?.identity?.name ??
    entity.identity?.title ??
    entity.identity?.name ??
    entity.title ??
    entity.name ??
    ""
  );
}

function upgradeSpotifyImageUrl(url: string): string {
  // Prefer 300x300 on Car Thing (crisp on 800x480 while saving RAM & USB bandwidth)
  return url.replace(
    "i.scdn.co/image/ab67616d00004851",
    "i.scdn.co/image/ab67616d00001e02"
  );
}

function scoreImageCandidate(entry: any, url: string): number {
  let score = 0;
  if (entry && typeof entry === "object") {
    const size = String(entry.size ?? "").toLowerCase();
    if (size === "large") score += 4000;
    else if (size === "xlarge") score += 3500;
    else if (size === "default" || size === "medium") score += 3000;
    else if (size === "small") score += 1000;
    const width = Number(entry.width ?? entry.dimensions?.width ?? 0);
    if (width >= 300 && width <= 640) score += 500;
    else if (width > 0) score += Math.min(width, 400);
  }
  if (url.includes("ab67616d00001e02")) score += 400;
  else if (url.includes("ab67616d0000b273")) score += 350;
  return score;
}

function extractImageUrl(source: any): string | null {
  if (!source) return null;
  if (typeof source === "string") {
    return source.startsWith("http") || source.startsWith("data:")
      ? upgradeSpotifyImageUrl(source)
      : null;
  }
  if (Array.isArray(source)) {
    let bestUrl: string | null = null;
    let bestScore = -1;
    for (const entry of source) {
      const url = extractImageUrl(entry);
      if (!url) continue;
      const score = scoreImageCandidate(entry, url);
      if (score > bestScore) {
        bestScore = score;
        bestUrl = url;
      }
    }
    return bestUrl;
  }
  if (typeof source === "object") {
    for (const key of ["url", "image_url", "cover_url", "src", "href"]) {
      if (typeof source[key] === "string" && source[key].startsWith("http")) {
        return upgradeSpotifyImageUrl(source[key]);
      }
    }
    for (const sizeKey of ["large", "xlarge", "default", "medium", "small"]) {
      if (source[sizeKey]) {
        const url = extractImageUrl(source[sizeKey]);
        if (url) return url;
      }
    }
    for (const nestedKey of [
      "visual_identity",
      "visuals",
      "images",
      "image",
      "cover",
      "cover_art",
      "artwork",
      "identity",
      "items",
    ]) {
      if (source[nestedKey]) {
        const url = extractImageUrl(source[nestedKey]);
        if (url) return url;
      }
    }
  }
  return null;
}

function unwrapList(candidate: any): any[] {
  if (!candidate) return [];
  if (Array.isArray(candidate)) return candidate;
  if (typeof candidate === "object") {
    if (Array.isArray(candidate.items)) return candidate.items;
    if (Array.isArray(candidate.entities)) return candidate.entities;
    if (Array.isArray(candidate.values)) return candidate.values;
  }
  return [];
}

function findArtistNamesRecursive(node: any, out: string[], seen: Set<string>, depth = 0) {
  if (!node || typeof node !== "object" || depth > 8) return;
  if (Array.isArray(node)) {
    for (const item of node) findArtistNamesRecursive(item, out, seen, depth + 1);
    return;
  }
  const entityType = String(node.entity_type ?? node.type ?? "").toLowerCase();
  const uri = String(node.uri ?? "");
  if (entityType === "artist" || uri.startsWith("spotify:artist:")) {
    const name = extractEntityName(node).trim();
    if (name && !seen.has(name)) {
      seen.add(name);
      out.push(name);
    }
    return;
  }
  for (const [key, val] of Object.entries(node)) {
    if (key === "images" || key === "visual_identity" || key === "visuals") continue;
    if (val && typeof val === "object") {
      findArtistNamesRecursive(val, out, seen, depth + 1);
    }
  }
}

function parseSoloistItem(raw: any): DeskThingTrack | null {
  if (!raw || typeof raw !== "object") return null;
  const decorations = raw.decorations ?? {};
  const identity = decorations.identity ?? raw.identity ?? raw.metadata ?? raw;
  const playback = decorations.playback ?? raw.playback ?? raw;
  const parent = decorations.parent ?? raw.parent ?? identity?.album ?? raw.album;

  const title: string =
    extractEntityName(raw) || identity?.title || identity?.name || raw.title || raw.name || "";
  if (!title) return null;

  const creatorSources = [
    decorations.creators,
    decorations.artists,
    identity?.creators,
    identity?.artists,
    raw.creators,
    raw.artists,
    parent?.decorations?.creators,
    parent?.creators,
    parent?.artists,
  ];
  let artistsList: string[] = [];
  for (const src of creatorSources) {
    const list = unwrapList(src);
    if (list.length > 0) {
      const names = list.map(extractEntityName).filter(Boolean);
      if (names.length > 0) {
        artistsList = names;
        break;
      }
    }
  }
  if (artistsList.length === 0) {
    const found: string[] = [];
    findArtistNamesRecursive(raw, found, new Set<string>());
    artistsList = found;
  }

  const subtitleFallback = identity?.subtitle ?? decorations.subtitle ?? raw.subtitle ?? "";
  const artist =
    artistsList.join(", ") ||
    (typeof identity?.artist === "string" ? identity.artist : extractEntityName(identity?.artist)) ||
    (typeof raw.artist === "string" ? raw.artist : extractEntityName(raw.artist)) ||
    (typeof subtitleFallback === "string" ? subtitleFallback.trim() : "") ||
    "Unknown Artist";

  const album = extractEntityName(parent);
  const coverUrl =
    extractImageUrl(decorations.visual_identity) ??
    extractImageUrl(decorations.visuals) ??
    extractImageUrl(decorations.images) ??
    extractImageUrl(decorations.image) ??
    extractImageUrl(identity) ??
    extractImageUrl(parent?.decorations) ??
    extractImageUrl(parent) ??
    extractImageUrl(raw) ??
    null;

  const uri: string = raw.uri ?? "";
  const id = uri || `${title.toLowerCase().trim()}::${artist.toLowerCase().trim()}`;
  const durationMs =
    Number(playback?.duration_ms ?? identity?.duration_ms ?? raw.duration_ms ?? 0) || 180_000;

  return { id, uri, title, artist, album, coverUrl, durationMs };
}

// --- PC-side Caches (so Car Thing needs zero internet access) ---
const lyricsCache = new Map<string, LyricLine[]>();
const coverDataUrlCache = new Map<string, string>();

async function fetchCoverAsDataUrl(url: string): Promise<string | null> {
  if (url.startsWith("data:")) return url;
  if (coverDataUrlCache.has(url)) return coverDataUrlCache.get(url)!;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") || "image/jpeg";
    const buf = Buffer.from(await res.arrayBuffer());
    const dataUrl = `data:${contentType};base64,${buf.toString("base64")}`;
    if (coverDataUrlCache.size > 40) {
      const firstKey = coverDataUrlCache.keys().next().value;
      if (firstKey) coverDataUrlCache.delete(firstKey);
    }
    coverDataUrlCache.set(url, dataUrl);
    return dataUrl;
  } catch {
    return null;
  }
}

async function fetchLyricsForTrack(track: DeskThingTrack): Promise<LyricLine[]> {
  const primaryArtist = track.artist.split(/,\s*|;\s*/)[0]?.trim() ?? "";
  if (!primaryArtist || primaryArtist.toLowerCase() === "unknown artist") return [];

  const cacheKey = `${track.title.toLowerCase()}::${primaryArtist.toLowerCase()}`;
  if (lyricsCache.has(cacheKey)) return lyricsCache.get(cacheKey)!;

  try {
    const query = new URLSearchParams({
      track_name: track.title,
      artist_name: primaryArtist,
    });
    if (track.album) query.set("album_name", track.album);
    if (track.durationMs) query.set("duration", String(Math.round(track.durationMs / 1000)));

    const res = await fetch(`https://lrclib.net/api/get?${query.toString()}`, {
      headers: { "Lrclib-Client": "Glint DeskThing" },
    });
    if (res.ok) {
      const data = (await res.json()) as { syncedLyrics?: string | null };
      const parsed = data.syncedLyrics ? parseSyncedLrc(data.syncedLyrics) : [];
      lyricsCache.set(cacheKey, parsed);
      return parsed;
    }

    const searchParams = new URLSearchParams({
      track_name: track.title,
      artist_name: primaryArtist,
    });
    const searchRes = await fetch(`https://lrclib.net/api/search?${searchParams.toString()}`, {
      headers: { "Lrclib-Client": "Glint DeskThing" },
    });
    if (!searchRes.ok) {
      lyricsCache.set(cacheKey, []);
      return [];
    }
    const candidates = (await searchRes.json()) as Array<{
      trackName?: string;
      artistName?: string;
      duration?: number;
      syncedLyrics?: string | null;
    }>;

    const normArtist = primaryArtist.toLowerCase();
    const targetSec = track.durationMs / 1000;
    const match = candidates.find((c) => {
      if (!c.syncedLyrics) return false;
      const ca = (c.artistName ?? "").toLowerCase();
      if (!ca.includes(normArtist) && !normArtist.includes(ca)) return false;
      if (typeof c.duration === "number" && c.duration > 0 && Math.abs(c.duration - targetSec) > 12) {
        return false;
      }
      return true;
    });

    const parsed = match?.syncedLyrics ? parseSyncedLrc(match.syncedLyrics) : [];
    lyricsCache.set(cacheKey, parsed);
    return parsed;
  } catch {
    return [];
  }
}

// --- Bridge State & Soloist WebSocket ---
let ws: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let companionPollTimer: ReturnType<typeof setInterval> | null = null;
let stopped = false;
let soloistWsUrl = "ws://127.0.0.1:9090";
let companionBaseUrl = "http://127.0.0.1:4190";
let lastCompanionTrackKey = "";

const state: GlintDeskThingState = {
  connected: false,
  statusText: "Connecting to Soloist...",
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

function pushNativeDeskThingSong() {
  if (!state.track) return;
  try {
    DeskThing.sendSong({
      version: 2,
      source: "glint",
      id: state.track.id,
      track_name: state.track.title,
      artist: state.track.artist,
      album: state.track.album,
      thumbnail: state.track.coverUrl ?? null,
      is_playing: state.isPlaying,
      track_progress: state.positionMs,
      track_duration: state.track.durationMs,
      volume: state.volume,
      shuffle_state: state.shuffle,
      repeat_state: state.repeat === "context" ? "all" : state.repeat,
      abilities: [
        SongAbilities.PLAY,
        SongAbilities.PAUSE,
        SongAbilities.STOP,
        SongAbilities.NEXT,
        SongAbilities.PREVIOUS,
        SongAbilities.FAST_FORWARD,
        SongAbilities.REWIND,
        SongAbilities.CHANGE_VOLUME,
        SongAbilities.SHUFFLE,
        SongAbilities.REPEAT,
      ],
      can_change_volume: true,
      can_fast_forward: true,
      can_like: false,
      can_set_output: false,
      can_skip: true,
      playlist: null,
      playlist_id: null,
      device: state.connected ? "Spotify Soloist" : (state.statusText || "System Media"),
      device_id: state.connected ? "soloist" : "glint",
    });
  } catch {
    // ignore if DeskThing server version differs
  }
}

function broadcastState() {
  DeskThing.send({
    type: "glint_state",
    payload: state,
  } as any);
  pushNativeDeskThingSong();
}

async function sendCompanionControl(action: string, positionMs?: number) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    await fetch(`${companionBaseUrl.replace(/\/$/, "")}/api/control`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(positionMs !== undefined ? { action, positionMs } : { action }),
      signal: controller.signal,
    });
    clearTimeout(timer);
  } catch {
    // Glint desktop server not reachable
  }
}

function sendSoloistCommand(command: string, extra?: Record<string, unknown>) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: "command", command, ...extra }));
    return;
  }
  // Fallback to Glint Desktop companion HTTP control endpoint when Soloist is offline
  switch (command) {
    case "play":
    case "pause":
      void sendCompanionControl("toggle_play");
      break;
    case "skip_next":
      void sendCompanionControl("next");
      break;
    case "skip_prev":
      void sendCompanionControl("previous");
      break;
    case "seek":
      if (typeof extra?.position_ms === "number") {
        void sendCompanionControl("seek", extra.position_ms);
      }
      break;
  }
}

async function pollGlintCompanionFallback() {
  if (stopped || (ws && ws.readyState === WebSocket.OPEN)) return;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1200);
    const res = await fetch(`${companionBaseUrl.replace(/\/$/, "")}/api/state`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return;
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
    };
    const m = data?.media;
    if (!m || !m.active || !m.title) return;

    const trackKey = `${m.title}::${m.artist ?? ""}::${m.album ?? ""}`;
    state.statusText = m.sourceApp || "System Media";
    state.isPlaying = Boolean(m.isPlaying);
    state.positionMs = Number(m.positionMs ?? 0);
    state.positionUpdatedAt = Date.now();
    state.track = {
      id: trackKey,
      uri: "",
      title: m.title,
      artist: m.artist || "Unknown Artist",
      album: m.album || "",
      coverUrl: m.coverDataUrl ?? null,
      durationMs: Number(m.durationMs ?? 180_000),
    };

    if (trackKey !== lastCompanionTrackKey) {
      lastCompanionTrackKey = trackKey;
      state.lyrics = [];
      broadcastState();
      const lines = await fetchLyricsCached(
        state.track.title,
        state.track.artist,
        state.track.album,
        state.track.durationMs
      );
      if (lastCompanionTrackKey === trackKey) {
        state.lyrics = lines;
        broadcastState();
      }
    } else {
      broadcastState();
    }
  } catch {
    // Glint desktop server offline; keep waiting for Soloist or Glint
  }
}

function connectSoloist() {
  if (stopped) return;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (ws) {
    ws.removeAllListeners();
    ws.close();
    ws = null;
  }

  state.connected = false;
  state.statusText = `Connecting to ${soloistWsUrl}...`;
  broadcastState();

  try {
    ws = new WebSocket(soloistWsUrl);

    ws.on("open", () => {
      state.connected = true;
      state.statusText = "Spotify Soloist";
      broadcastState();
    });

    ws.on("message", async (rawBuf) => {
      try {
        const msg = JSON.parse(rawBuf.toString());
        if (!msg || typeof msg !== "object") return;

        let changed = false;

        if (typeof msg.status === "string") {
          state.isPlaying = msg.status === "playing";
          changed = true;
        } else if (typeof msg.is_playing === "boolean") {
          state.isPlaying = msg.is_playing;
          changed = true;
        }

        if (typeof msg.position_ms === "number") {
          state.positionMs = msg.position_ms;
          state.positionUpdatedAt = Date.now();
          changed = true;
        } else if (typeof msg.position === "number") {
          state.positionMs = msg.position;
          state.positionUpdatedAt = Date.now();
          changed = true;
        } else if (typeof msg.position?.position_ms === "number") {
          state.positionMs = msg.position.position_ms;
          state.positionUpdatedAt = Date.now();
          changed = true;
        }

        if (typeof msg.volume === "number") {
          state.volume = msg.volume;
          changed = true;
        }

        if (msg.options) {
          if (typeof msg.options.shuffle === "boolean") {
            state.shuffle = msg.options.shuffle;
            changed = true;
          }
          if (msg.options.repeat === "off" || msg.options.repeat === "context" || msg.options.repeat === "track") {
            state.repeat = msg.options.repeat;
            changed = true;
          }
        }

        const rawItem = msg.item ?? msg.track;
        if (rawItem !== undefined) {
          const parsed = parseSoloistItem(rawItem);
          const prev = state.track;
          if (parsed) {
            const isSameTrack = prev && prev.id === parsed.id;
            if (isSameTrack) {
              if (parsed.artist === "Unknown Artist" && prev.artist !== "Unknown Artist") {
                parsed.artist = prev.artist;
              }
              if (!parsed.album && prev.album) parsed.album = prev.album;
              if (!parsed.coverUrl && prev.coverUrl) parsed.coverUrl = prev.coverUrl;
            }
            const trackChanged = !isSameTrack;
            state.track = parsed;
            if (trackChanged) state.lyrics = [];
            changed = true;

            // Resolve cover art as base64 on PC so Car Thing renders over USB with no internet
            if (parsed.coverUrl && !parsed.coverUrl.startsWith("data:")) {
              const targetId = parsed.id;
              fetchCoverAsDataUrl(parsed.coverUrl).then((dataUrl) => {
                if (dataUrl && state.track?.id === targetId) {
                  state.track = { ...state.track, coverUrl: dataUrl };
                  broadcastState();
                }
              });
            }

            // Fetch synced lyrics on PC
            if (trackChanged || state.lyrics.length === 0) {
              const targetId = parsed.id;
              fetchLyricsForTrack(parsed).then((lines) => {
                if (state.track?.id === targetId) {
                  state.lyrics = lines;
                  broadcastState();
                }
              });
            }
          } else {
            state.track = null;
            state.lyrics = [];
            changed = true;
          }
        }

        if (changed) broadcastState();
      } catch {
        // ignore malformed frames
      }
    });

    ws.on("error", () => {
      state.connected = false;
      state.statusText = "Soloist offline (retrying...)";
      broadcastState();
    });

    ws.on("close", () => {
      ws = null;
      state.connected = false;
      if (!stopped) {
        state.statusText = "Soloist offline (retrying...)";
        broadcastState();
        reconnectTimer = setTimeout(connectSoloist, 4000);
      }
    });
  } catch {
    reconnectTimer = setTimeout(connectSoloist, 4000);
  }
}

// --- DeskThing Lifecycle ---
const start = async () => {
  stopped = false;

  await DeskThing.initSettings({
    soloist_ws_url: {
      id: "soloist_ws_url",
      type: SETTING_TYPES.STRING,
      label: "Spotify Soloist WebSocket URL",
      description: "Primary live Spotify Soloist endpoint (e.g. ws://127.0.0.1:9090)",
      value: "ws://127.0.0.1:9090",
    },
    glint_companion_url: {
      id: "glint_companion_url",
      type: SETTING_TYPES.STRING,
      label: "Glint Desktop Fallback URL",
      description: "Automatic fallback to Glint Desktop local server when Soloist is offline",
      value: "http://127.0.0.1:4190",
    },
    lyrics_offset_ms: {
      id: "lyrics_offset_ms",
      type: SETTING_TYPES.NUMBER,
      label: "Lyrics Sync Offset (ms)",
      description: "Fine-tune lyric timing (-1500 to +1500 ms)",
      value: 0,
      min: -1500,
      max: 1500,
    },
    low_gpu_mode: {
      id: "low_gpu_mode",
      type: SETTING_TYPES.BOOLEAN,
      label: "Car Thing Performance Mode",
      description: "Disables heavy backdrop blur & drop-shadows for smooth 60fps on Car Thing",
      value: true,
    },
    ui_style: {
      id: "ui_style",
      type: SETTING_TYPES.SELECT,
      label: "Theme Style",
      description: "Choose a visual theme for Glint DeskThing",
      value: "material",
      options: [
        { label: "Classic Open", value: "classic" },
        { label: "Material You (M3)", value: "material" },
        { label: "Studio Glass", value: "glass" },
        { label: "Liquid Glass", value: "liquid" },
        { label: "Tactile Hardware", value: "hardware" },
        { label: "Neubrutalism", value: "brutalist" },
        { label: "Neumorphism", value: "neumorphic" },
        { label: "Retro Hi-Fi Deck", value: "hifi" },
        { label: "Swiss Editorial", value: "swiss" },
        { label: "Windows Fluent", value: "fluent" },
      ],
    },
    widget_layout: {
      id: "widget_layout",
      type: SETTING_TYPES.SELECT,
      label: "Widget Style",
      description: "Choose the player widget layout",
      value: "split-karaoke",
      options: [
        { label: "Classic Deck", value: "classic-deck" },
        { label: "Split Karaoke", value: "split-karaoke" },
        { label: "Pill Player", value: "pill-player" },
        { label: "Big Art", value: "big-art" },
        { label: "Vinyl Card", value: "vinyl-card" },
      ],
    },
    cover_shape: {
      id: "cover_shape",
      type: SETTING_TYPES.SELECT,
      label: "Album Cover Shape",
      description: "Shape for album artwork",
      value: "rounded",
      options: [
        { label: "Rounded", value: "rounded" },
        { label: "Square", value: "square" },
        { label: "Squircle", value: "squircle" },
        { label: "Circle", value: "circle" },
        { label: "Spinning Vinyl", value: "vinyl" },
      ],
    },
    pill_single_lyric: {
      id: "pill_single_lyric",
      type: SETTING_TYPES.BOOLEAN,
      label: "Single Lyric Line in Pill Player",
      description: "Display a live animated single lyric line in Pill Player mode",
      value: true,
    },
    animate_widget_lyrics: {
      id: "animate_widget_lyrics",
      type: SETTING_TYPES.BOOLEAN,
      label: "Animate Lyrics in Widget Views",
      description: "Enable word-by-word karaoke highlighting inside Pill Player, Big Art, and Vinyl Card",
      value: true,
    },
    idle_indicator: {
      id: "idle_indicator",
      type: SETTING_TYPES.SELECT,
      label: "No-Lyrics Indicator",
      description: "Show either pulsing ellipsis (•••) or equalizer bars when no lyrics are active",
      value: "ellipsis",
      options: [
        { label: "Ellipsis (•••)", value: "ellipsis" },
        { label: "Equalizer Bars", value: "eq" },
      ],
    },
    show_on_screen_controls: {
      id: "show_on_screen_controls",
      type: SETTING_TYPES.BOOLEAN,
      label: "Show On-Screen Media Controls",
      description: "Off by default so DeskThing's built-in play/pause/volume controls handle playback",
      value: false,
    },
    animation_preset: {
      id: "animation_preset",
      type: SETTING_TYPES.SELECT,
      label: "Animation Style",
      description: "Motion preset for buttons, lyrics, and background",
      value: "expressive",
      options: [
        { label: "Expressive", value: "expressive" },
        { label: "Smooth", value: "smooth" },
        { label: "Minimal", value: "minimal" },
      ],
    },
  });

  const saved = await DeskThing.getSettings();
  if (saved) {
    if (typeof saved.soloist_ws_url?.value === "string" && saved.soloist_ws_url.value.trim()) {
      soloistWsUrl = saved.soloist_ws_url.value.trim();
    }
    if (
      typeof saved.glint_companion_url?.value === "string" &&
      saved.glint_companion_url.value.trim()
    ) {
      companionBaseUrl = saved.glint_companion_url.value.trim();
    }
    if (typeof saved.lyrics_offset_ms?.value === "number") {
      state.lyricsOffsetMs = saved.lyrics_offset_ms.value;
    }
    if (typeof saved.low_gpu_mode?.value === "boolean") {
      state.lowGpuMode = saved.low_gpu_mode.value;
    }
    if (isValidUiStyle(saved.ui_style?.value)) {
      state.uiStyle = saved.ui_style.value;
    }
    if (
      saved.widget_layout?.value === "classic-deck" ||
      saved.widget_layout?.value === "split-karaoke" ||
      saved.widget_layout?.value === "pill-player" ||
      saved.widget_layout?.value === "big-art" ||
      saved.widget_layout?.value === "vinyl-card"
    ) {
      state.widgetLayout = saved.widget_layout.value;
    }
    if (
      saved.cover_shape?.value === "rounded" ||
      saved.cover_shape?.value === "square" ||
      saved.cover_shape?.value === "squircle" ||
      saved.cover_shape?.value === "circle" ||
      saved.cover_shape?.value === "vinyl"
    ) {
      state.coverShape = saved.cover_shape.value;
    }
    if (typeof saved.pill_single_lyric?.value === "boolean") {
      state.pillSingleLyric = saved.pill_single_lyric.value;
    }
    if (typeof saved.animate_widget_lyrics?.value === "boolean") {
      state.animateWidgetLyrics = saved.animate_widget_lyrics.value;
    }
    if (saved.idle_indicator?.value === "ellipsis" || saved.idle_indicator?.value === "eq") {
      state.idleIndicator = saved.idle_indicator.value;
    }
    if (typeof saved.show_on_screen_controls?.value === "boolean") {
      state.showOnScreenControls = saved.show_on_screen_controls.value;
    }
    if (
      saved.animation_preset?.value === "expressive" ||
      saved.animation_preset?.value === "smooth" ||
      saved.animation_preset?.value === "minimal"
    ) {
      state.animationPreset = saved.animation_preset.value;
    }
  }

  try {
    DeskThing.initActions([
      { id: "toggle_play", name: "Play / Pause", description: "Toggle playback via Soloist or Glint", enabled: true },
      { id: "next_track", name: "Next Track", description: "Skip to the next track", enabled: true },
      { id: "prev_track", name: "Previous Track", description: "Return to the previous track", enabled: true },
      { id: "cycle_layout", name: "Cycle Widget Layout", description: "Switch between Split Karaoke, Pill, Big Art, and Vinyl Card", enabled: true },
      { id: "cycle_theme", name: "Cycle Theme", description: "Switch through Glint's 9 DeskThing themes", enabled: true },
      { id: "toggle_controls", name: "Toggle On-Screen Controls", description: "Show or hide on-screen media buttons", enabled: true },
    ] as any);
  } catch {
    // ignore if DeskThing server doesn't support initActions
  }

  connectSoloist();
  if (companionPollTimer) clearInterval(companionPollTimer);
  companionPollTimer = setInterval(() => {
    void pollGlintCompanionFallback();
  }, 900);
};

const stop = async () => {
  stopped = true;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (companionPollTimer) {
    clearInterval(companionPollTimer);
    companionPollTimer = null;
  }
  if (ws) {
    ws.removeAllListeners();
    ws.close();
    ws = null;
  }
};

DeskThing.on(DESKTHING_EVENTS.START, start);
DeskThing.on(DESKTHING_EVENTS.STOP, stop);

DeskThing.on(DESKTHING_EVENTS.SETTINGS, (settings: any) => {
  const payload = settings?.payload ?? settings;
  if (!payload) return;
  let urlChanged = false;
  if (typeof payload.soloist_ws_url?.value === "string") {
    const nextUrl = payload.soloist_ws_url.value.trim() || "ws://127.0.0.1:9090";
    if (nextUrl !== soloistWsUrl) {
      soloistWsUrl = nextUrl;
      urlChanged = true;
    }
  }
  if (typeof payload.glint_companion_url?.value === "string") {
    companionBaseUrl = payload.glint_companion_url.value.trim() || "http://127.0.0.1:4190";
  }
  if (typeof payload.lyrics_offset_ms?.value === "number") {
    state.lyricsOffsetMs = payload.lyrics_offset_ms.value;
  }
  if (typeof payload.low_gpu_mode?.value === "boolean") {
    state.lowGpuMode = payload.low_gpu_mode.value;
  }
  if (isValidUiStyle(payload.ui_style?.value)) {
    state.uiStyle = payload.ui_style.value;
  }
  if (
    payload.widget_layout?.value === "classic-deck" ||
    payload.widget_layout?.value === "split-karaoke" ||
    payload.widget_layout?.value === "pill-player" ||
    payload.widget_layout?.value === "big-art" ||
    payload.widget_layout?.value === "vinyl-card"
  ) {
    state.widgetLayout = payload.widget_layout.value;
  }
  if (
    payload.cover_shape?.value === "rounded" ||
    payload.cover_shape?.value === "square" ||
    payload.cover_shape?.value === "squircle" ||
    payload.cover_shape?.value === "circle" ||
    payload.cover_shape?.value === "vinyl"
  ) {
    state.coverShape = payload.cover_shape.value;
  }
  if (typeof payload.pill_single_lyric?.value === "boolean") {
    state.pillSingleLyric = payload.pill_single_lyric.value;
  }
  if (typeof payload.animate_widget_lyrics?.value === "boolean") {
    state.animateWidgetLyrics = payload.animate_widget_lyrics.value;
  }
  if (payload.idle_indicator?.value === "ellipsis" || payload.idle_indicator?.value === "eq") {
    state.idleIndicator = payload.idle_indicator.value;
  }
  if (typeof payload.show_on_screen_controls?.value === "boolean") {
    state.showOnScreenControls = payload.show_on_screen_controls.value;
  }
  if (
    payload.animation_preset?.value === "expressive" ||
    payload.animation_preset?.value === "smooth" ||
    payload.animation_preset?.value === "minimal"
  ) {
    state.animationPreset = payload.animation_preset.value;
  }
  if (urlChanged) connectSoloist();
  else broadcastState();
});

DeskThing.on("glint_cmd" as any, (data: any) => {
  const req = data?.request;
  const payload = data?.payload ?? {};
  switch (req) {
    case "sync":
      broadcastState();
      break;
    case "toggle_play":
      sendSoloistCommand(state.isPlaying ? "pause" : "play");
      break;
    case "play":
      sendSoloistCommand("play");
      break;
    case "pause":
      sendSoloistCommand("pause");
      break;
    case "skip_next":
      sendSoloistCommand("skip_next");
      break;
    case "skip_prev":
      sendSoloistCommand("skip_prev");
      break;
    case "seek":
      if (typeof payload.position_ms === "number") {
        sendSoloistCommand("seek", { position_ms: Math.max(0, Math.floor(payload.position_ms)) });
      }
      break;
    case "set_volume":
      if (typeof payload.volume === "number") {
        sendSoloistCommand("set_volume", {
          volume: Math.max(0, Math.min(100, Math.round(payload.volume))),
        });
      }
      break;
    case "set_shuffle":
      sendSoloistCommand("set_shuffle", { enabled: Boolean(payload.enabled) });
      break;
    case "set_repeat":
      if (payload.mode === "off" || payload.mode === "context" || payload.mode === "track") {
        sendSoloistCommand("set_repeat", { mode: payload.mode });
      }
      break;
    case "set_pref":
      if (isValidUiStyle(payload.uiStyle)) state.uiStyle = payload.uiStyle;
      if (
        payload.widgetLayout === "classic-deck" ||
        payload.widgetLayout === "split-karaoke" ||
        payload.widgetLayout === "pill-player" ||
        payload.widgetLayout === "big-art" ||
        payload.widgetLayout === "vinyl-card"
      ) {
        state.widgetLayout = payload.widgetLayout;
      }
      if (
        payload.coverShape === "rounded" ||
        payload.coverShape === "square" ||
        payload.coverShape === "squircle" ||
        payload.coverShape === "circle" ||
        payload.coverShape === "vinyl"
      ) {
        state.coverShape = payload.coverShape;
      }
      if (typeof payload.pillSingleLyric === "boolean") state.pillSingleLyric = payload.pillSingleLyric;
      if (typeof payload.animateWidgetLyrics === "boolean") {
        state.animateWidgetLyrics = payload.animateWidgetLyrics;
      }
      if (payload.idleIndicator === "ellipsis" || payload.idleIndicator === "eq") {
        state.idleIndicator = payload.idleIndicator;
      }
      if (typeof payload.showOnScreenControls === "boolean") {
        state.showOnScreenControls = payload.showOnScreenControls;
      }
      if (
        payload.animationPreset === "expressive" ||
        payload.animationPreset === "smooth" ||
        payload.animationPreset === "minimal"
      ) {
        state.animationPreset = payload.animationPreset;
      }
      if (typeof payload.lowGpuMode === "boolean") state.lowGpuMode = payload.lowGpuMode;
      broadcastState();
      break;
  }
});

DeskThing.on(DESKTHING_EVENTS.ACTION, (data: any) => {
  const actionId = data?.payload?.id ?? data?.id;
  const layouts: WidgetLayout[] = ["classic-deck", "split-karaoke", "pill-player", "big-art", "vinyl-card"];
  const themes: UiStyle[] = Array.from(VALID_UI_STYLES);
  switch (actionId) {
    case "toggle_play":
      sendSoloistCommand(state.isPlaying ? "pause" : "play");
      break;
    case "next_track":
      sendSoloistCommand("skip_next");
      break;
    case "prev_track":
      sendSoloistCommand("skip_prev");
      break;
    case "cycle_layout":
      state.widgetLayout = layouts[(layouts.indexOf(state.widgetLayout) + 1) % layouts.length];
      broadcastState();
      break;
    case "cycle_theme":
      state.uiStyle = themes[(themes.indexOf(state.uiStyle) + 1) % themes.length];
      broadcastState();
      break;
    case "toggle_controls":
      state.showOnScreenControls = !state.showOnScreenControls;
      broadcastState();
      break;
  }
});

// Native DeskThing Audio Source handlers (integrates with DeskThing's built-in play/pause/volume/dial controls)
DeskThing.on("get" as any, (data: any) => {
  if (data?.request === "song" || data?.request === "refresh") {
    pushNativeDeskThingSong();
  }
});

DeskThing.on("set" as any, (data: any) => {
  const req = data?.request;
  const val = data?.payload;
  const numVal =
    typeof val === "number"
      ? val
      : typeof val?.position === "number"
      ? val.position
      : typeof val?.volume === "number"
      ? val.volume
      : undefined;

  switch (req) {
    case "play":
      sendSoloistCommand("play");
      break;
    case "pause":
    case "stop":
      sendSoloistCommand("pause");
      break;
    case "next":
      sendSoloistCommand("skip_next");
      break;
    case "previous":
      sendSoloistCommand("skip_prev");
      break;
    case "fast_forward":
      sendSoloistCommand("seek", { position_ms: state.positionMs + (numVal || 15_000) });
      break;
    case "rewind":
      sendSoloistCommand("seek", { position_ms: Math.max(0, state.positionMs - (numVal || 15_000)) });
      break;
    case "seek":
      if (numVal !== undefined) sendSoloistCommand("seek", { position_ms: Math.max(0, Math.floor(numVal)) });
      break;
    case "volume":
    case "vol":
      if (numVal !== undefined) {
        sendSoloistCommand("set_volume", { volume: Math.max(0, Math.min(100, Math.round(numVal))) });
      }
      break;
    case "shuffle":
      sendSoloistCommand("set_shuffle", { enabled: Boolean(val) });
      break;
    case "repeat":
      if (val === "off" || val === "all" || val === "context" || val === "track") {
        sendSoloistCommand("set_repeat", { mode: val === "all" ? "context" : val });
      }
      break;
  }
});
