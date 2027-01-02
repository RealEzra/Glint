import { secondsToBeat } from "@/lib/local/beatMatch";
import { BeatListener } from "@/lib/local/beatListener";
import { BUILD_BEATS, BUILD_EVENT, type BuildDetail, type BuildUp, dropWait, SHORTEST_BEATS } from "@/lib/local/buildUp";
import type { Deck } from "@/lib/local/deck";
import { beatMs } from "@/lib/local/effects";
import { barToLandOn, beatFrom, landingNear, landings, LATE_SECONDS, nextLanding, type Road, studyRoad } from "@/lib/local/road";
import type { SongSound } from "@/lib/local/songSound";
import type { SoundRack } from "@/lib/local/soundRack";

/** Let go sooner than this, and it was a tap. */
const TAP_MS = 350;
const LOOK_MS = 20;
/** The drop is set up this many beats before it comes, so a busy page can't make it late. */
const SET_BEATS = 0.6;
/** More than this off, and someone went to another place in the song. In seconds. */
const JUMP = 0.25;
/** What was found out about the last few songs. */
const KEEPS = 12;

interface BuildHost {
  /** Makes one when there's none yet, which opens the song again. */
  rack: () => SoundRack | null;
  /** How much later the song is heard, in seconds. */
  delay: () => number;
  deck: () => Deck;
  bpm: () => number | null;
  rate: () => number;
  playing: () => boolean;
  loudness: () => number;
  song: SongSound;
  /** The song was read, and may not be needed again. */
  onRead: () => void;
  onNotice: (message: string) => void;
}

/** What's known about the song ahead. */
export type Sight = "reading" | "ready" | "no-beat" | "none";

interface Aim {
  deck: Deck;
  /** Of the song it was planned for. */
  path?: string;
  /** In seconds of the song. */
  at: number;
  from: number;
  beats: number;
}

/** Someone's hand on the build-up. It knows the song ahead, so a tap leads to the next drop, and letting go lands on a bar. */
export class BuildHand {
  private host: BuildHost;
  private roads = new Map<string, { road: Road; bpm: number | null }>();
  private reading: string | null = null;
  private unreadable: string | null = null;
  private build: { up: BuildUp; ear: BeatListener | null; beat: number; dropTimer?: number } | null = null;
  private held: { since: number; tookOver: boolean } | null = null;
  private aim: Aim | null = null;
  private timer: number | undefined;
  private clock: { at: number; time: number } | null = null;
  private listeners = new Set<() => void>();

  constructor(host: BuildHost) {
    this.host = host;
  }

  // ---- The song ahead ----

  /** Looks at the song that plays, if that hasn't happened yet. */
  async lookAhead(): Promise<void> {
    const path = this.host.deck().track?.path;
    const bpm = this.host.bpm();
    if (!path || this.reading === path || this.unreadable === path || this.roads.get(path)?.bpm === bpm) return;
    this.reading = path;
    this.changed();
    const song = await this.host.song.read(true);
    const road = song && song !== "too-long" ? await studyRoad(song.sound, { bpm: bpm ?? undefined }).catch(() => null) : null;
    this.host.onRead();
    if (road) {
      this.roads.delete(path);
      this.roads.set(path, { road, bpm });
      if (this.roads.size > KEEPS) this.roads.delete(this.roads.keys().next().value!);
    } else if (song === "too-long") this.unreadable = path;
    if (this.reading === path) this.reading = null;
    this.changed();
  }

  get road(): Road | null {
    return this.roads.get(this.host.deck().track?.path ?? "")?.road ?? null;
  }

  private get clearRoad(): Road | null {
    const { road } = this;
    return road && road.beats.length > 0 ? road : null;
  }

  get sight(): Sight {
    const { road } = this;
    if (road) return road.beats.length > 0 ? "ready" : "no-beat";
    return this.reading ? "reading" : "none";
  }

  /** Where the song is, as heard. In seconds of the song. */
  get place(): number {
    const { audio } = this.host.deck();
    return Math.max(0, this.now - (audio.paused ? 0 : this.host.delay() * audio.playbackRate));
  }

  /** The same, without the way to someone's ears. It's known while the song is being opened, too. */
  private get now(): number {
    return this.host.deck().positionMs / 1000;
  }

  /** Where it's going to land, and where it begins. While someone holds it, that's where it would land if they let go. */
  get landing(): { at: number; from: number; sure: boolean } | null {
    const { aim, clearRoad: road } = this;
    if (aim) return { at: aim.at, from: aim.from, sure: true };
    if (!this.held || !road || !this.build) return null;
    const { audio } = this.host.deck();
    const beat = barToLandOn(road, this.now, LATE_SECONDS * audio.playbackRate);
    return beat === null ? null : { at: road.beats[beat], from: this.now - this.build.up.beats * this.build.beat * audio.playbackRate, sure: false };
  }

  get aimed(): boolean {
    return this.aim !== null;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private changed() {
    this.listeners.forEach((tell) => tell());
  }

  // ---- By hand ----

  press() {
    const tookOver = this.aim !== null;
    this.cancel();
    const rack = this.host.rack();
    if (!rack || !this.host.playing()) return;
    void this.lookAhead();
    const { clearRoad: road } = this;
    const { audio } = this.host.deck();
    const next = road?.beats[beatFrom(road, this.now)];
    const beat = beatMs(this.host.bpm()) / this.host.rate() / 1000;
    // What repeats has to start on a beat to sound right
    const wait = next === undefined ? 0 : Math.min(beat, (next - this.now) / audio.playbackRate);
    this.begin(rack, { beat, wait });
    this.held = { since: performance.now(), tookOver };
    this.changed();
  }

  /** Another effect can take over, and then there's no drop. */
  release(drop: boolean) {
    const { held, build } = this;
    if (!held) return;
    this.held = null;
    const tapped = performance.now() - held.since < TAP_MS;
    if (!drop || !build || tapped) {
      this.cancel();
      // A second tap calls it off
      if (drop && tapped && !held.tookOver) void this.aimAhead();
      return;
    }
    this.land();
  }

  private land() {
    const { build, clearRoad: road } = this;
    if (!build) return;
    const deck = this.host.deck();
    const { now } = this;
    const { playbackRate } = deck.audio;
    const beat = road && barToLandOn(road, now, LATE_SECONDS * playbackRate);
    if (road && beat !== null) {
      const at = road.beats[beat];
      if (at <= now) return this.drop(0.02);
      this.goFor({ deck, at, from: now - build.up.beats * build.beat * playbackRate, beats: BUILD_BEATS });
      return;
    }
    if (build.up.beats < SHORTEST_BEATS) return this.cancel();
    const bpm = this.host.bpm();
    const beatAt = bpm && build.ear?.deck === deck ? build.ear.beatAt(bpm) : null;
    this.drop(dropWait(bpm && beatAt !== null ? secondsToBeat({ bpm, beatAt, rate: this.host.rate() }, now) : (1 - (build.up.beats % 1)) * build.beat, build.beat));
  }

  // ---- By itself ----

  /** Builds up to the next drop, or to the start of a bar. */
  async aimAhead() {
    const deck = this.host.deck();
    const path = deck.track?.path;
    await this.lookAhead();
    if (this.host.deck() !== deck || deck.track?.path !== path || this.aim || this.held || !this.host.playing()) return;
    const { clearRoad: road } = this;
    const { now } = this;
    if (!road) {
      // Nobody knows where the beats are, so they're counted from now
      const beat = beatMs(this.host.bpm()) / 1000;
      return this.goFor({ deck, at: now + BUILD_BEATS * beat, from: now, beats: BUILD_BEATS });
    }
    const beat = nextLanding(road, now);
    if (beat === null) return this.host.onNotice("The song ends before a build-up would fit in");
    this.aimAtBeat(road, beat);
  }

  /** Builds up to a place that someone pointed at, in seconds of the song. */
  aimAt(at: number) {
    const { clearRoad: road } = this;
    if (!road || !this.host.playing()) return;
    const beat = landingNear(road, this.now, at);
    if (beat !== null) this.aimAtBeat(road, beat);
  }

  /** To the bar after or before the one it leads to. */
  aimFurther(by: 1 | -1) {
    const { clearRoad: road, aim } = this;
    if (!road || !this.host.playing()) return;
    if (!aim) return void this.aimAhead();
    const bars = landings(road, this.now);
    const next = by > 0 ? bars.find((beat) => road.beats[beat] > aim.at + 0.01) : bars.filter((beat) => road.beats[beat] < aim.at - 0.01).pop();
    if (next !== undefined) this.aimAtBeat(road, next);
  }

  private aimAtBeat(road: Road, beat: number) {
    const deck = this.host.deck();
    const beats = Math.max(1, Math.min(BUILD_BEATS, beat - beatFrom(road, this.now + 0.05)));
    this.cancel();
    this.goFor({ deck, at: road.beats[beat], from: road.beats[beat - beats], beats });
  }

  private goFor(aim: Omit<Aim, "path">) {
    this.aim = { ...aim, path: aim.deck.track?.path };
    this.clock = { at: this.now, time: performance.now() / 1000 };
    window.clearInterval(this.timer);
    this.timer = window.setInterval(() => this.look(), LOOK_MS);
    this.look();
    this.changed();
  }

  private look() {
    const { aim } = this;
    const rack = this.host.rack();
    if (!aim || !rack) return;
    if (this.host.deck() !== aim.deck || aim.deck.track?.path !== aim.path) return this.cancel();
    const { currentTime: at, playbackRate: rate, paused, readyState } = aim.deck.audio;
    // It's being opened again to go through the rack
    if (paused || readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return;
    const time = performance.now() / 1000;
    const { clock } = this;
    const jumped = clock !== null && (at < clock.at - JUMP || at > clock.at + (time - clock.time) * rate + JUMP);
    this.clock = { at, time };
    if (jumped) return this.cancel();
    const left = (aim.at - at) / rate;
    const beat = (aim.at - aim.from) / aim.beats / rate;
    const until = (aim.from - at) / rate;
    if (!this.build && until <= LOOK_MS / 500) this.begin(rack, { beat, wait: Math.max(0, until), length: aim.beats });
    if (this.build && left <= SET_BEATS * beat) this.drop(Math.max(0.02, left));
  }

  // ---- The sound ----

  private begin(rack: SoundRack, how: { beat: number; wait: number; length?: number }) {
    this.build = { up: rack.buildUp(this.host.loudness(), how), ear: this.clearRoad ? null : new BeatListener(rack, this.host.deck()), beat: how.beat };
    tell("up", how.beat * (how.length ?? BUILD_BEATS) * 1000);
  }

  private drop(wait: number) {
    const { build } = this;
    if (!build) return;
    window.clearInterval(this.timer);
    build.ear?.stop();
    build.up.drop(wait);
    build.dropTimer = window.setTimeout(() => {
      this.build = null;
      this.aim = null;
      tell("drop", build.beat * 1000);
      this.changed();
    }, (wait + this.host.delay()) * 1000);
  }

  /** Everything goes back to how it was, without a drop. */
  cancel() {
    const { build, aim, held } = this;
    window.clearInterval(this.timer);
    this.aim = null;
    this.held = null;
    this.build = null;
    if (build) {
      window.clearTimeout(build.dropTimer);
      build.ear?.stop();
      build.up.cancel();
      tell("off", 0);
    }
    if (build || aim || held) this.changed();
  }
}

function tell(phase: BuildDetail["phase"], ms: number) {
  window.dispatchEvent(new CustomEvent<BuildDetail>(BUILD_EVENT, { detail: { phase, ms } }));
}
