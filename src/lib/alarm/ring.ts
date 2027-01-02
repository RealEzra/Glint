import { type Alarm, riseLevel, RISE_MS, SNOOZE_MS, SNOOZED_RISE_MS } from "@/lib/alarm/alarm";
import type { LocalRepeat } from "@/lib/local/localQueue";

/** A song can take a while to open, such as from a drive that has to wake up. */
const SILENT_MS = 12_000;
/** Nobody is there to turn it off. */
const GIVE_UP_MS = 60 * 60_000;

export type Ringing = { kind: "off" } | { kind: "ringing"; since: number } | { kind: "snoozing"; until: number };

/** What the alarm needs from the rest of Glint. Everything is about Glint's own songs. */
export interface AlarmHost {
  playing: () => boolean;
  /** Whether a song really makes sound. A file that's gone also counts as playing until the player gives up. */
  heard: () => boolean;
  /** Starts the music, or does nothing when there's none. */
  play: (alarm: Alarm) => Promise<void>;
  /** Pauses what plays. */
  pause: () => void;
  /** Goes on where it was paused. */
  resume: (alarm: Alarm) => void;
  volume: () => number;
  setVolume: (volume: number) => void;
  repeat: () => LocalRepeat;
  setRepeat: (repeat: LocalRepeat) => void;
  /** Part of the volume, from 0 to 1. */
  setLevel: (level: number) => void;
  /** Lets the lights get brighter for so long, or puts them back to normal with null. */
  lights: (riseMs: number | null) => void;
  /** A sound that needs no files, this loud from 0 to 1. Null ends it. */
  chime: (loudness: number | null) => void;
  /** Brings Glint to the front. */
  show: () => void;
  onChange: (state: Ringing) => void;
}

/** Everything from the first quiet notes until someone is up. */
export class Ring {
  state: Ringing = { kind: "off" };
  private host: AlarmHost;
  private alarm: Alarm | null = null;
  private riseMs = RISE_MS;
  /** The music was heard, so when it's paused now, someone did that. */
  private heard = false;
  /** When that was the last time, or when it began to ring. */
  private heardAt = 0;
  /** How it was before, to put it back. Null while the volume isn't the alarm's. */
  private before: { volume: number; repeat: LocalRepeat } | null = null;
  /** It's as loud as someone wants it, so it doesn't rise. Until the next snooze. */
  private ownVolume = false;

  constructor(host: AlarmHost) {
    this.host = host;
  }

  private go(state: Ringing) {
    this.state = state;
    this.host.onChange(state);
  }

  async start(alarm: Alarm, now: number, riseMs = RISE_MS) {
    const { host } = this;
    if (this.state.kind !== "off") return;
    this.alarm = alarm;
    // Someone fell asleep with music on, or is up already. It doesn't get quieter for that.
    const goesOn = alarm.music === "last" && host.playing();
    this.rise(now, riseMs);
    if (goesOn) {
      this.heard = true;
      this.ownVolume = true;
      return;
    }
    const { state } = this;
    host.setLevel(riseLevel(0, riseMs));
    await host.play(alarm).catch(() => {});
    // Someone was faster
    if (this.state !== state) return this.state.kind === "off" ? this.putBack(true) : undefined;
    this.before = { volume: host.volume(), repeat: host.repeat() };
    host.setVolume(alarm.volume);
    // A short playlist would leave them in silence
    if (this.before.repeat === "off") host.setRepeat("context");
  }

  private rise(now: number, riseMs: number) {
    this.riseMs = riseMs;
    this.heard = false;
    this.heardAt = now;
    this.ownVolume = false;
    this.go({ kind: "ringing", since: now });
    if (this.alarm?.lights) this.host.lights(riseMs);
    this.host.show();
  }

  tick(now: number) {
    const { host, state, alarm } = this;
    if (state.kind === "off" || !alarm) return;
    if (state.kind === "snoozing") {
      if (now < state.until) return;
      // Someone is up and plays something already
      if (host.playing()) return this.end(false);
      this.rise(now, SNOOZED_RISE_MS);
      host.setLevel(riseLevel(0, SNOOZED_RISE_MS));
      host.resume(alarm);
      return;
    }
    const passed = now - state.since;
    if (host.heard()) {
      this.heard = true;
      this.heardAt = now;
      host.chime(null);
    } else if (this.heard && !host.playing()) return this.end(false);
    if (passed > GIVE_UP_MS) return this.end(true);
    const level = riseLevel(passed, this.riseMs);
    // Also when the music gets stuck later
    if (now - this.heardAt > SILENT_MS) host.chime((level * alarm.volume) / 100);
    // Someone turned it up or down, so from now on it's as loud as they want it
    if (this.before && host.volume() !== alarm.volume) {
      this.before = null;
      this.ownVolume = true;
    }
    // After a snooze it gets louder in any case, up to the volume that's set
    host.setLevel(this.ownVolume ? 1 : level);
  }

  snooze(now: number) {
    if (this.state.kind !== "ringing") return;
    this.go({ kind: "snoozing", until: now + SNOOZE_MS });
    this.hush();
    // For someone who plays something else until then
    this.host.setLevel(1);
  }

  stop() {
    if (this.state.kind !== "off") this.end(true);
  }

  /** The alarm is over and the music stays, as loud as it is right now. */
  keepPlaying(now: number) {
    const { state, before, host, alarm } = this;
    if (state.kind !== "ringing" || !alarm) return;
    if (before) host.setVolume(Math.max(1, Math.round(alarm.volume * riseLevel(now - state.since, this.riseMs))));
    if (before) host.setRepeat(before.repeat);
    this.before = null;
    this.end(false);
  }

  private hush() {
    const { host } = this;
    host.chime(null);
    host.lights(null);
    if (host.playing()) host.pause();
  }

  private end(pauses: boolean) {
    this.go({ kind: "off" });
    this.putBack(pauses);
  }

  private putBack(pauses: boolean) {
    const { host, before } = this;
    if (pauses) this.hush();
    else {
      host.chime(null);
      host.lights(null);
    }
    if (before) {
      host.setRepeat(before.repeat);
      // Only while it's quiet, or it could suddenly be loud
      if (!host.playing()) host.setVolume(before.volume);
    }
    host.setLevel(1);
    this.before = null;
  }
}
