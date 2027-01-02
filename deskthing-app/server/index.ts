import { DeskThing } from "@deskthing/server";
import { DESKTHING_EVENTS, SETTING_TYPES, SongAbilities } from "@deskthing/types";
import WebSocket from "ws";
import { fetchWithin } from "../../src/lib/companion/connection";
import { LyricsFollower, type TimedLine as LyricLine } from "../../src/lib/lyrics/computerLyrics";
import { findOnlineLyrics } from "../src/onlineLyrics";
import { pickPrefs, withPrefs } from "./prefs";
import { type DesktopControl, DesktopPlayer, type DesktopState, type DeskThingTrack, noPlayback, type Playback } from "./desktop";
import { askHands, askLibrary, coverAddress } from "./library";
import { Outbox } from "./outbox";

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

export interface GlintDeskThingState extends Playback {
  /** To Soloist. */
  connected: boolean;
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
  /** Small surprises are on in Glint. */
  surprises: boolean;
  /** Glint plays this song itself, so it can be remixed. */
  own: boolean;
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
    // Enough for the covers of a list and the way back through it
    if (coverDataUrlCache.size > 80) {
      const firstKey = coverDataUrlCache.keys().next().value;
      if (firstKey) coverDataUrlCache.delete(firstKey);
    }
    coverDataUrlCache.set(url, dataUrl);
    return dataUrl;
  } catch {
    return null;
  }
}

// --- Bridge State & Soloist WebSocket ---
let ws: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let companionPollTimer: ReturnType<typeof setInterval> | null = null;
let stopped = false;
let soloistWsUrl = "ws://127.0.0.1:9090";
let companionBaseUrl = "http://127.0.0.1:4190";

const state: GlintDeskThingState = {
  connected: false,
  ...noPlayback(),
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
  surprises: false,
  own: false,
};

// Both are followed on their own, and `state` has the one that the Car Thing shows
const desktop = new DesktopPlayer(noPlayback());
const soloist = noPlayback();
const outbox = new Outbox<GlintDeskThingState>();
let lyricsVersion: number | undefined;

const soloistIsOpen = () => ws?.readyState === WebSocket.OPEN;
const showsDesktop = () => desktop.leads(soloistIsOpen() ? soloist : null);

// Glint's own lyrics for the song come first: .lrc files, tags, and what someone picked
const lyricsFollower = new LyricsFollower<DeskThingTrack>(findOnlineLyrics, (lines) => {
  state.lyrics = lines;
  broadcastState();
});

let unsaved: ReturnType<typeof pickPrefs<GlintDeskThingState>> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

/** Keeps what was changed on the Car Thing for the next start. Several changes in a row are saved once. */
function savePrefs() {
  unsaved = pickPrefs(state);
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const prefs = unsaved;
    try {
      const settings = await DeskThing.getSettings();
      if (settings && prefs) DeskThing.saveSettings(withPrefs(settings, prefs));
    } catch {
      // It still counts until DeskThing closes
    }
    if (unsaved === prefs) unsaved = null;
  }, 400);
}

const companionUrl = () => companionBaseUrl.replace(/\/$/, "");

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
        ...(state.canShuffle ? [SongAbilities.SHUFFLE, SongAbilities.REPEAT] : []),
      ],
      can_change_volume: true,
      can_fast_forward: true,
      can_like: false,
      can_set_output: false,
      can_skip: true,
      playlist: null,
      playlist_id: null,
      device: state.statusText || "System Media",
      device_id: showsDesktop() ? "glint" : "soloist",
    });
  } catch {
    // ignore if DeskThing server version differs
  }
}

function broadcastState() {
  DeskThing.send({
    type: "glint_state",
    payload: outbox.state(state),
  } as any);
  if (outbox.songChanged(state, showsDesktop() ? "glint" : "soloist", Date.now())) pushNativeDeskThingSong();
}

/** Shows what the player in charge does now. */
function showPlayback() {
  const fromDesktop = showsDesktop();
  const before = state.track?.id;
  Object.assign(state, fromDesktop ? desktop.state : soloist, { own: fromDesktop && desktop.own });
  // First, so a new song isn't sent with the last one's lyrics. Without a version this asks the computer each time, and Soloist reports a lot.
  if (fromDesktop) void lyricsFollower.update(state.track, companionUrl(), lyricsVersion);
  else if (state.track?.id !== before) void lyricsFollower.update(state.track, companionUrl());
  broadcastState();
}

async function sendCompanionControl(control: DesktopControl) {
  try {
    await fetchWithin(1500, `${companionUrl()}/api/control`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(control),
    });
  } catch {
    // Glint desktop server not reachable
  }
}

async function sendSoloistCommand(command: string, extra?: Record<string, unknown>) {
  if (!showsDesktop()) {
    const send = (command: string, extra?: Record<string, unknown>) => ws?.send(JSON.stringify({ type: "command", command, ...extra }));
    if (command === "set_repeat") {
      // The same two that Glint sends
      send("set_repeat_context", { enabled: extra?.mode === "context" });
      send("set_repeat_track", { enabled: extra?.mode === "track" });
    } else send(command, extra);
    return;
  }
  const controls = desktop.control(command, extra, Date.now());
  if (controls.length > 0) showPlayback();
  for (const control of controls) await sendCompanionControl(control);
}

let asking = false;

async function askDesktop() {
  if (stopped || asking) return;
  asking = true;
  const askedAt = Date.now();
  let answer: DesktopState | null = null;
  try {
    const res = await fetchWithin(1200, `${companionUrl()}/api/state`);
    if (res.ok) answer = (await res.json()) as DesktopState;
  } catch {
    // Glint isn't open
  } finally {
    asking = false;
  }
  if (stopped) return;
  const before = showsDesktop();
  if (answer) {
    desktop.read(answer, askedAt, Date.now());
    state.surprises = desktop.surprises;
    lyricsVersion = answer.lyricsVersion;
  } else {
    desktop.missed();
  }
  // Nothing changes on the Car Thing while it follows Soloist
  if (before || showsDesktop()) showPlayback();
}

let turn = 0;

/** Soloist tells by itself what it plays, so Glint is asked less often then. It could still start a song of its own. */
function lookAround() {
  turn++;
  if (showsDesktop() || turn % 3 === 0) void askDesktop();
  if (!showsDesktop()) void lyricsFollower.update(state.track, companionUrl());
}

/** Tries again later, and less often while Glint on the computer does the job. */
function retrySoloist() {
  reconnectTimer = setTimeout(connectSoloist, desktop.answers ? 15_000 : 4000);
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

  try {
    ws = new WebSocket(soloistWsUrl);

    ws.on("open", () => {
      state.connected = true;
      // Until it says what it plays. Glint often shows the same song already.
      Object.assign(soloist, desktop.own ? noPlayback() : desktop.state, { statusText: "Spotify Soloist", connectionLost: false, canShuffle: true });
      showPlayback();
    });

    ws.on("message", async (rawBuf) => {
      try {
        const msg = JSON.parse(rawBuf.toString());
        if (!msg || typeof msg !== "object") return;

        const before = showsDesktop();
        let changed = false;

        if (typeof msg.status === "string") {
          soloist.isPlaying = msg.status === "playing";
          changed = true;
        } else if (typeof msg.is_playing === "boolean") {
          soloist.isPlaying = msg.is_playing;
          changed = true;
        }

        if (typeof msg.position_ms === "number") {
          soloist.positionMs = msg.position_ms;
          soloist.positionUpdatedAt = Date.now();
          changed = true;
        } else if (typeof msg.position === "number") {
          soloist.positionMs = msg.position;
          soloist.positionUpdatedAt = Date.now();
          changed = true;
        } else if (typeof msg.position?.position_ms === "number") {
          soloist.positionMs = msg.position.position_ms;
          soloist.positionUpdatedAt = Date.now();
          changed = true;
        }

        if (typeof msg.volume === "number") {
          soloist.volume = msg.volume;
          changed = true;
        }

        if (msg.options) {
          if (typeof msg.options.shuffle === "boolean") {
            soloist.shuffle = msg.options.shuffle;
            changed = true;
          }
          if (msg.options.repeat === "off" || msg.options.repeat === "context" || msg.options.repeat === "track") {
            soloist.repeat = msg.options.repeat;
            changed = true;
          }
        }

        const rawItem = msg.item ?? msg.track;
        if (rawItem !== undefined) {
          const parsed = parseSoloistItem(rawItem);
          const prev = soloist.track;
          if (parsed) {
            const isSameTrack = prev && prev.id === parsed.id;
            if (isSameTrack) {
              if (parsed.artist === "Unknown Artist" && prev.artist !== "Unknown Artist") {
                parsed.artist = prev.artist;
              }
              if (!parsed.album && prev.album) parsed.album = prev.album;
              if (!parsed.coverUrl && prev.coverUrl) parsed.coverUrl = prev.coverUrl;
            }
            soloist.track = parsed;
            changed = true;

            // Resolve cover art as base64 on PC so Car Thing renders over USB with no internet
            if (parsed.coverUrl && !parsed.coverUrl.startsWith("data:")) {
              const targetId = parsed.id;
              fetchCoverAsDataUrl(parsed.coverUrl).then((dataUrl) => {
                if (dataUrl && soloist.track?.id === targetId) {
                  soloist.track = { ...soloist.track, coverUrl: dataUrl };
                  if (!showsDesktop()) showPlayback();
                }
              });
            }
          } else {
            soloist.track = null;
            changed = true;
          }
        }

        if (changed && !(before && showsDesktop())) showPlayback();
      } catch {
        // ignore malformed frames
      }
    });

    ws.on("error", () => {
      // "close" comes right after
      state.connected = false;
    });

    ws.on("close", () => {
      ws = null;
      state.connected = false;
      if (!stopped) retrySoloist();
    });
  } catch {
    retrySoloist();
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
      { id: "cycle_theme", name: "Cycle Theme", description: "Switch to the next theme", enabled: true },
      { id: "open_library", name: "Open Library", description: "Choose music from Glint's library, or see what's up next", enabled: true },
      { id: "open_remix", name: "Open Remix", description: "Turn the dial for the filter and hold it for a loop, while Glint plays your own music", enabled: true },
      { id: "toggle_controls", name: "Toggle On-Screen Controls", description: "Show or hide on-screen media buttons", enabled: true },
    ] as any);
  } catch {
    // ignore if DeskThing server doesn't support initActions
  }

  connectSoloist();
  if (companionPollTimer) clearInterval(companionPollTimer);
  companionPollTimer = setInterval(lookAround, 900);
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
  // These settings can be from just before a change on the Car Thing
  if (unsaved) Object.assign(state, unsaved);
  if (urlChanged) connectSoloist();
  else broadcastState();
});

/** Every Car Thing hears each answer, and knows its own by the ID. */
function sendAnswer(id: unknown, answer: object) {
  DeskThing.send({ type: "glint_library", payload: { ...answer, id } } as any);
}

async function answerLibrary({ id, request }: any) {
  const answer = await askLibrary(companionUrl(), request);
  sendAnswer(id, answer);
  // Shows the song it just chose without waiting for the next turn
  if (answer.ok && (request?.type === "play" || request?.type === "jump")) await askDesktop();
}

async function answerCover({ id, cover }: any) {
  const address = coverAddress(companionUrl(), cover);
  sendAnswer(id, { ok: true, cover: address && (await fetchCoverAsDataUrl(address)) });
}

DeskThing.on("glint_cmd" as any, (data: any) => {
  const req = data?.request;
  const payload = data?.payload ?? {};
  switch (req) {
    case "sync":
      outbox.forget();
      broadcastState();
      break;
    case "library":
      void answerLibrary(payload);
      break;
    case "cover":
      void answerCover(payload);
      break;
    case "hands":
      void askHands(companionUrl(), payload.hands).then((answer) => sendAnswer(payload.id, answer));
      break;
    case "toggle_play":
      void sendSoloistCommand(state.isPlaying ? "pause" : "play");
      break;
    case "play":
      void sendSoloistCommand("play");
      break;
    case "pause":
      void sendSoloistCommand("pause");
      break;
    case "skip_next":
      void sendSoloistCommand("skip_next");
      break;
    case "skip_prev":
      void sendSoloistCommand("skip_prev");
      break;
    case "seek":
      if (typeof payload.position_ms === "number") {
        void sendSoloistCommand("seek", { position_ms: Math.max(0, Math.floor(payload.position_ms)) });
      }
      break;
    case "set_volume":
      if (typeof payload.volume === "number") {
        void sendSoloistCommand("set_volume", {
          volume: Math.max(0, Math.min(100, Math.round(payload.volume))),
        });
      }
      break;
    case "set_shuffle":
      void sendSoloistCommand("set_shuffle", { enabled: Boolean(payload.enabled) });
      break;
    case "set_repeat":
      if (payload.mode === "off" || payload.mode === "context" || payload.mode === "track") {
        void sendSoloistCommand("set_repeat", { mode: payload.mode });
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
      savePrefs();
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
      void sendSoloistCommand(state.isPlaying ? "pause" : "play");
      break;
    case "next_track":
      void sendSoloistCommand("skip_next");
      break;
    case "prev_track":
      void sendSoloistCommand("skip_prev");
      break;
    case "cycle_layout":
      state.widgetLayout = layouts[(layouts.indexOf(state.widgetLayout) + 1) % layouts.length];
      savePrefs();
      broadcastState();
      break;
    case "cycle_theme":
      state.uiStyle = themes[(themes.indexOf(state.uiStyle) + 1) % themes.length];
      savePrefs();
      broadcastState();
      break;
    case "open_library":
      DeskThing.send({ type: "glint_open_library", payload: {} } as any);
      break;
    case "open_remix":
      if (state.own) DeskThing.send({ type: "glint_open_remix", payload: {} } as any);
      break;
    case "toggle_controls":
      state.showOnScreenControls = !state.showOnScreenControls;
      savePrefs();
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
      void sendSoloistCommand("play");
      break;
    case "pause":
    case "stop":
      void sendSoloistCommand("pause");
      break;
    case "next":
      void sendSoloistCommand("skip_next");
      break;
    case "previous":
      void sendSoloistCommand("skip_prev");
      break;
    case "fast_forward":
      void sendSoloistCommand("seek", { position_ms: state.positionMs + (numVal || 15_000) });
      break;
    case "rewind":
      void sendSoloistCommand("seek", { position_ms: Math.max(0, state.positionMs - (numVal || 15_000)) });
      break;
    case "seek":
      if (numVal !== undefined) void sendSoloistCommand("seek", { position_ms: Math.max(0, Math.floor(numVal)) });
      break;
    case "volume":
    case "vol":
      if (numVal !== undefined) {
        void sendSoloistCommand("set_volume", { volume: Math.max(0, Math.min(100, Math.round(numVal))) });
      }
      break;
    case "shuffle":
      void sendSoloistCommand("set_shuffle", { enabled: Boolean(val) });
      break;
    case "repeat":
      if (val === "off" || val === "all" || val === "context" || val === "track") {
        void sendSoloistCommand("set_repeat", { mode: val === "all" ? "context" : val });
      }
      break;
  }
});
