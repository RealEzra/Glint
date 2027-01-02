// What the Car Thing shows and controls through Glint on the computer: everything while Soloist isn't there, and Glint's own songs.
import { ConnectionWatch } from "../../src/lib/companion/connection";

export type RepeatMode = "off" | "context" | "track";

export interface DeskThingTrack {
  id: string;
  uri: string;
  title: string;
  artist: string;
  album: string;
  coverUrl: string | null;
  durationMs: number;
}

/** The part of the Car Thing's state that comes from a player. */
export interface Playback {
  statusText: string;
  /** Glint on the computer doesn't answer any more. */
  connectionLost: boolean;
  track: DeskThingTrack | null;
  isPlaying: boolean;
  positionMs: number;
  positionUpdatedAt: number;
  volume: number;
  /** Only Glint's own songs and Soloist can shuffle and repeat. */
  canShuffle: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
}

/** The answer of /api/state. */
export interface DesktopState {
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
    speed?: number;
    /** Glint plays this song itself. */
    own?: boolean;
  };
  volume?: number;
  /** Left out when the player can't shuffle and repeat. */
  shuffle?: boolean;
  repeat?: RepeatMode;
  lyricsVersion?: number;
  /** Small surprises are on. Older versions leave it out. */
  surprises?: boolean;
}

/** The body of /api/control. */
export interface DesktopControl {
  action: string;
  positionMs?: number;
  volume?: number;
}

export const noPlayback = (): Playback => ({
  statusText: "Connecting…",
  connectionLost: false,
  track: null,
  isPlaying: false,
  positionMs: 0,
  positionUpdatedAt: Date.now(),
  volume: 80,
  canShuffle: true,
  shuffle: false,
  repeat: "off",
});

const NEXT_REPEAT: Record<RepeatMode, RepeatMode> = { off: "context", context: "track", track: "off" };

/** Answers can still have the old volume for a moment after it was changed here. */
const SETTLE_MS = 1000;

export class DesktopPlayer {
  /** Whether Glint answered last time. */
  answers = false;
  /** Whether it's a song that Glint plays itself, which Soloist knows nothing about. */
  own = false;
  surprises = false;
  private reported = "";
  private settledAt = 0;
  /** The same for playing and pausing, so turning the dial doesn't hold that up. */
  private playSettledAt = 0;
  private speed = 1;
  private readonly connection: ConnectionWatch;

  constructor(readonly state: Playback) {
    this.connection = new ConnectionWatch((lost) => {
      state.connectionLost = lost;
      if (!lost) return;
      this.answers = false;
      this.own = false;
      state.statusText = "Open Glint on your computer";
      // Nobody knows if the song still plays, so it stops moving until the next answer
      state.isPlaying = false;
    });
  }

  read(answer: DesktopState, askedAt: number, now: number) {
    const { state } = this;
    this.answers = true;
    this.connection.answered();
    this.surprises = answer.surprises === true;
    if (askedAt >= this.settledAt) {
      if (typeof answer.volume === "number") state.volume = answer.volume;
      state.shuffle = answer.shuffle ?? false;
      state.repeat = answer.repeat ?? "off";
    }
    state.canShuffle = answer.shuffle !== undefined;

    const m = answer.media;
    this.own = Boolean(m?.active && m.title && m.own);
    if (!m?.active || !m.title) {
      Object.assign(state, { statusText: "Nothing playing", track: null, isPlaying: false, positionMs: 0, positionUpdatedAt: now });
      return;
    }
    const id = `${m.title}::${m.artist ?? ""}::${m.album ?? ""}`;
    // An answer from before someone pressed the button doesn't turn it back
    const pressed = askedAt < this.playSettledAt && id === state.track?.id;
    const isPlaying = pressed ? state.isPlaying : Boolean(m.isPlaying);
    const reported = `${id}\n${m.positionMs ?? 0}`;
    this.speed = m.speed ?? 1;
    // Glint only sends a new position now and then, so between those the song goes on from here
    const position = reported === this.reported && isPlaying && state.isPlaying
      ? this.placeAt(now)
      : reported === this.reported && pressed ? state.positionMs : (m.positionMs ?? 0);
    this.reported = reported;
    state.statusText = m.sourceApp || "System Media";
    state.track = {
      id,
      uri: "",
      title: m.title,
      artist: m.artist || "Unknown Artist",
      album: m.album || "",
      coverUrl: m.coverDataUrl ?? null,
      durationMs: m.durationMs ?? 0,
    };
    state.isPlaying = isPlaying;
    state.positionMs = Math.round(state.track.durationMs ? Math.min(position, state.track.durationMs) : position);
    state.positionUpdatedAt = now;
  }

  private placeAt = (now: number) => this.state.positionMs + (now - this.state.positionUpdatedAt) * this.speed;

  missed() {
    this.connection.missed();
  }

  /** Whether the Car Thing follows Glint. While Soloist is connected, that's only for Glint's own songs, until Spotify goes on. */
  leads(soloist: Playback | null): boolean {
    return !soloist || (this.own && (this.state.isPlaying || !soloist.isPlaying));
  }

  /** What to ask of Glint for a command of the Car Thing. Changes the state right away, as the next answer takes a moment. */
  control(command: string, extra: Record<string, unknown> | undefined, now: number): DesktopControl[] {
    const { state } = this;
    switch (command) {
      case "play":
      case "pause": {
        // Glint only has one button for both
        const on = command === "play";
        if (state.isPlaying === on) return [];
        if (state.track) {
          if (!on) state.positionMs = Math.round(Math.min(this.placeAt(now), state.track.durationMs || Infinity));
          Object.assign(state, { isPlaying: on, positionUpdatedAt: now });
          this.playSettledAt = now + SETTLE_MS;
        }
        return [{ action: "toggle_play" }];
      }
      case "skip_next":
        return [{ action: "next" }];
      case "skip_prev":
        return [{ action: "previous" }];
      case "seek":
        return typeof extra?.position_ms === "number" ? [{ action: "seek", positionMs: extra.position_ms }] : [];
      case "set_volume":
        if (typeof extra?.volume !== "number") return [];
        state.volume = extra.volume;
        this.settledAt = now + SETTLE_MS;
        return [{ action: "set_volume", volume: extra.volume }];
      case "set_shuffle":
        if (!state.canShuffle || extra?.enabled === state.shuffle) return [];
        state.shuffle = !state.shuffle;
        this.settledAt = now + SETTLE_MS;
        return [{ action: "toggle_shuffle" }];
      case "set_repeat": {
        const mode = extra?.mode as RepeatMode;
        if (!state.canShuffle || !(mode in NEXT_REPEAT)) return [];
        const steps: DesktopControl[] = [];
        for (; state.repeat !== mode; state.repeat = NEXT_REPEAT[state.repeat]) steps.push({ action: "cycle_repeat" });
        this.settledAt = now + SETTLE_MS;
        return steps;
      }
      default:
        return [];
    }
  }
}
