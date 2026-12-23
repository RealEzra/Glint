export type SoloistConnectionStatus = "disconnected" | "connecting" | "connected" | "error";

export interface SoloistParsedTrack {
  id: string;
  uri: string;
  title: string;
  artist: string;
  album: string;
  coverUrl: string | null;
  durationMs: number;
  queueSource?: string;
  queueUid?: string;
}

export interface SoloistPlaybackSnapshot {
  isPlaying?: boolean;
  isActive?: boolean;
  positionMs?: number;
  volume?: number;
  shuffle?: boolean;
  repeat?: "off" | "context" | "track";
  track?: SoloistParsedTrack | null;
  /** Set for explicit track-change events, as opposed to general state updates. */
  trackChanged?: boolean;
  queue?: SoloistParsedTrack[];
  previousTracks?: SoloistParsedTrack[];
  deviceName?: string;
}

interface SoloistCallbacks {
  onStatus: (status: SoloistConnectionStatus, message?: string) => void;
  onUpdate: (snapshot: SoloistPlaybackSnapshot) => void;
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

export function upgradeSpotifyImageUrl(url: string): string {
  // Spotify's CDN encodes resolution in the 16-char hash prefix:
  // ab67616d00004851 = 64x64, ab67616d00001e02 = 300x300, ab67616d0000b273 = 640x640
  return url
    .replace("i.scdn.co/image/ab67616d00004851", "i.scdn.co/image/ab67616d0000b273")
    .replace("i.scdn.co/image/ab67616d00001e02", "i.scdn.co/image/ab67616d0000b273");
}

function scoreImageCandidate(entry: any, url: string): number {
  let score = 0;
  if (entry && typeof entry === "object") {
    const size = String(entry.size ?? "").toLowerCase();
    if (size === "xlarge") score += 4000;
    else if (size === "large") score += 3000;
    else if (size === "default" || size === "medium") score += 2000;
    else if (size === "small") score += 1000;

    const width = Number(entry.width ?? entry.dimensions?.width ?? 0);
    if (width > 0) score += width;
  }
  if (url.includes("ab67616d0000b273")) score += 640;
  else if (url.includes("ab67616d00001e02")) score += 300;
  else if (url.includes("ab67616d00004851")) score += 64;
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
    // Direct URL fields
    for (const key of ["url", "image_url", "cover_url", "src", "href"]) {
      if (typeof source[key] === "string" && source[key].startsWith("http")) {
        return upgradeSpotifyImageUrl(source[key]);
      }
    }
    // Soloist size-keyed image maps (prefer highest quality first)
    for (const sizeKey of ["xlarge", "large", "default", "medium", "small"]) {
      if (source[sizeKey]) {
        const url = extractImageUrl(source[sizeKey]);
        if (url) return url;
      }
    }
    // Nested image containers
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
    for (const item of node) {
      findArtistNamesRecursive(item, out, seen, depth + 1);
    }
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
    // Skip unrelated subtrees like parent/album if we already check them separately only as fallback
    if (key === "images" || key === "visual_identity" || key === "visuals") continue;
    if (val && typeof val === "object") {
      findArtistNamesRecursive(val, out, seen, depth + 1);
    }
  }
}

export function parseSoloistItem(raw: any): SoloistParsedTrack | null {
  if (!raw || typeof raw !== "object") return null;

  const decorations = raw.decorations ?? {};
  const identity = decorations.identity ?? raw.identity ?? raw.metadata ?? raw;
  const playback = decorations.playback ?? raw.playback ?? raw;
  const parent = decorations.parent ?? raw.parent ?? identity?.album ?? raw.album;

  const title: string =
    extractEntityName(raw) || identity?.title || identity?.name || raw.title || raw.name || "";
  if (!title) return null;

  // 1. Check known artist/creator fields first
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

  // 2. Fallback: recursively locate any entity with entity_type === "artist" or uri "spotify:artist:*"
  if (artistsList.length === 0) {
    const found: string[] = [];
    findArtistNamesRecursive(raw, found, new Set<string>());
    artistsList = found;
  }

  const subtitleFallback =
    identity?.subtitle ?? decorations.subtitle ?? raw.subtitle ?? "";

  const artist =
    artistsList.join(", ") ||
    (typeof identity?.artist === "string" ? identity.artist : extractEntityName(identity?.artist)) ||
    (typeof raw.artist === "string" ? raw.artist : extractEntityName(raw.artist)) ||
    (typeof subtitleFallback === "string" ? subtitleFallback.trim() : "") ||
    "Unknown Artist";

  if (artist === "Unknown Artist") {
    console.warn("[Soloist] Could not find artist in item:", JSON.stringify(raw));
  }

  const album = extractEntityName(parent);

  // Extract highest-resolution cover image URL from track decorations, parent (album), or raw object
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

export function parseSoloistQueueEntry(entry: any): SoloistParsedTrack | null {
  if (!entry || typeof entry !== "object") return null;
  const rawItem = entry.item && typeof entry.item === "object" ? entry.item : entry;
  const parsed = parseSoloistItem(rawItem);
  if (!parsed) return null;
  if (typeof entry.source === "string") {
    parsed.queueSource = entry.source;
  }
  if (typeof entry.uid === "string") {
    parsed.queueUid = entry.uid;
  }
  return parsed;
}

export class SoloistClient {
  private ws: WebSocket | null = null;
  private url: string;
  private callbacks: SoloistCallbacks;
  private closedManually = false;
  private reconnectTimer = 0;

  constructor(url: string, callbacks: SoloistCallbacks) {
    this.url = url;
    this.callbacks = callbacks;
  }

  connect() {
    this.closedManually = false;
    window.clearTimeout(this.reconnectTimer);
    this.callbacks.onStatus("connecting");

    try {
      const ws = new WebSocket(this.url);
      this.ws = ws;

      ws.onopen = () => {
        this.callbacks.onStatus("connected");
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          if (msg?.type !== "position_sync") {
            console.debug("[Soloist]", msg);
          }
          this.handleMessage(msg);
        } catch {
          // ignore malformed frames
        }
      };

      ws.onerror = () => {
        this.callbacks.onStatus("error", `Cannot reach Spotify Soloist at ${this.url}`);
      };

      ws.onclose = () => {
        this.ws = null;
        if (!this.closedManually) {
          this.callbacks.onStatus("disconnected");
          this.reconnectTimer = window.setTimeout(() => this.connect(), 5000);
        }
      };
    } catch (err) {
      this.callbacks.onStatus(
        "error",
        err instanceof Error ? err.message : "Invalid WebSocket URL"
      );
    }
  }

  disconnect() {
    this.closedManually = true;
    window.clearTimeout(this.reconnectTimer);
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.callbacks.onStatus("disconnected");
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  sendCommand(command: string, extra?: Record<string, unknown>): boolean {
    if (!this.isConnected() || !this.ws) return false;
    this.ws.send(JSON.stringify({ type: "command", command, ...extra }));
    return true;
  }

  private handleMessage(msg: any) {
    if (!msg || typeof msg !== "object") return;
    const type: string = msg.type ?? "";

    const snap: SoloistPlaybackSnapshot = {};

    if (typeof msg.status === "string") {
      snap.isPlaying = msg.status === "playing";
    } else if (typeof msg.is_playing === "boolean") {
      snap.isPlaying = msg.is_playing;
    } else if (typeof msg.paused === "boolean") {
      snap.isPlaying = !msg.paused;
    }

    if (typeof msg.is_active === "boolean") snap.isActive = msg.is_active;
    if (typeof msg.position_ms === "number") {
      snap.positionMs = msg.position_ms;
    } else if (typeof msg.position === "number") {
      snap.positionMs = msg.position;
    } else if (typeof msg.position?.position_ms === "number") {
      snap.positionMs = msg.position.position_ms;
    }
    if (typeof msg.volume === "number") snap.volume = msg.volume;

    if (msg.options) {
      if (typeof msg.options.shuffle === "boolean") snap.shuffle = msg.options.shuffle;
      if (typeof msg.options.repeat === "string") {
        const r = msg.options.repeat;
        if (r === "off" || r === "context" || r === "track") snap.repeat = r;
      }
    }

    if (msg.device?.name) snap.deviceName = msg.device.name;
    if (typeof msg.device_name === "string") snap.deviceName = msg.device_name;

    if (msg.item !== undefined) {
      snap.track = parseSoloistItem(msg.item);
      if (type === "track_changed") {
        snap.trackChanged = true;
      }
    } else if (msg.track !== undefined) {
      snap.track = parseSoloistItem(msg.track);
    }

    const rawUpcoming =
      msg.upcoming ??
      msg.upcoming_tracks ??
      msg.result?.upcoming ??
      msg.result?.upcoming_tracks ??
      msg.data?.upcoming ??
      msg.data?.upcoming_tracks ??
      msg.queue ??
      msg.next_tracks;
    if (type === "queue_changed" || Array.isArray(rawUpcoming)) {
      if (Array.isArray(rawUpcoming)) {
        snap.queue = rawUpcoming
          .map((q: any) => parseSoloistQueueEntry(q))
          .filter((t: SoloistParsedTrack | null): t is SoloistParsedTrack => Boolean(t));
      }
    }

    const rawPrevious =
      msg.previous ??
      msg.previous_tracks ??
      msg.result?.previous ??
      msg.data?.previous;
    if (Array.isArray(rawPrevious)) {
      snap.previousTracks = rawPrevious
        .map((q: any) => parseSoloistQueueEntry(q))
        .filter((t: SoloistParsedTrack | null): t is SoloistParsedTrack => Boolean(t));
    }

    if (Object.keys(snap).length > 0) {
      this.callbacks.onUpdate(snap);
    }
  }
}
