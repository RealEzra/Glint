import { keep } from "@/lib/keep";
import { BeatListener, findFirstBeat } from "@/lib/local/beatListener";
import { type Grid, matchTempo, secondsToBeat, waitForBeat } from "@/lib/local/beatMatch";
import { loadLocalCover } from "@/lib/local/covers";
import { Deck } from "@/lib/local/deck";
import { LocalQueue, type LocalRepeat } from "@/lib/local/localQueue";
import { BUILD_BEATS, BUILD_EVENT, type BuildDetail, type BuildUp, dropWait, SHORTEST_BEATS } from "@/lib/local/buildUp";
import { beatMs, changesSound, type Effects, type HoldEffect, NO_EFFECTS } from "@/lib/local/effects";
import { PlayAlong } from "@/lib/local/playAlong";
import { TwoDecks } from "@/lib/local/twoDecks";
import { BarDealer } from "@/lib/local/barDealer";
import { WordBoard } from "@/lib/local/wordBoard";
import { PadBoard } from "@/lib/local/padBoard";
import { evenedVolume } from "@/lib/local/replayGain";
import { DEFAULT_SOUND, type SoundSettings } from "@/lib/local/sound";
import { StepGate } from "@/lib/local/stepGate";
import { RecordHand } from "@/lib/local/recordHand";
import { SoundRack } from "@/lib/local/soundRack";
import { FadeOut } from "@/lib/local/sleepFade";
import { SoftSwitch } from "@/lib/local/softSwitch";
import { QUIET_NEEDLE, SCRATCH_EVENT, type ScratchDetail, setNeedle } from "@/lib/local/scratch";
import { pickStyle } from "@/lib/local/transitionPick";
import { gaplessPlan, makePlan, type TransitionPlan } from "@/lib/local/transitionPlans";
import { TransitionRun } from "@/lib/local/transitionRun";
import { crossfadeSeconds, type PlayedStyle, TRANSITION_EVENT, type TransitionDetail, type TransitionStyle } from "@/lib/local/transitions";
import { QueueSaver, type SavedQueue } from "@/lib/local/savedQueue";
import { isServerPath } from "@/lib/server/serverSong";
import { type LocalPlayerApi, type LocalPlayerState, type LocalTrack, type PlayOptions, RECENT_SHOWN } from "@/lib/local/types";

interface LocalPlayerCallbacks {
  onChange: (state: LocalPlayerState) => void;
  onError: (message: string) => void;
  /** Something didn't work, and the music goes on. */
  onNotice: (message: string) => void;
  /** The keyboard's media keys. They go the way of every other button, since a Jam takes those over. */
  onNext: () => void;
  onPrevious: () => void;
  onSeek: (positionMs: number) => void;
}

/** Other webviews can lose the sound of files streamed by the asset protocol once it goes through the sound rack. */
const RACK_CAN_STREAM = navigator.userAgent.includes("Windows");

/** The next song is opened this long before it's needed. */
const OPEN_EARLY_MS = 15_000;
/** Without a crossfade, the last song gets this long to play its very end. */
const FINISH_MS = 250;
/** With transitions on, the next song is already opened after this much of a song, so skipping can use one too. */
const SKIP_READY_MS = 3000;
/** Listening for the beat starts this long before the end. */
const LISTEN_MS = 14_000;
/** An echo rings on for a while after the next song took over. */
const ECHO_REST_MS = 1500;
/** From playing to running backwards. */
const TURN_BACK_SECONDS = 0.16;
/** This close to its end, a song could be over before it's paused. */
const SOFT_END_MS = 500;
const WAITING_MS = 200;
/** How often others hear about it while the speed keeps changing. */
const SPEED_NEWS_MS = 80;
/** How long a tape takes to stop, and to get going again. */
const TAPE_STOP_MS = 900;
const TAPE_START_MS = 350;
/** The slowest that browsers play. */
const MIN_RATE = 0.0625;

/** The transition picked for two songs. */
interface Picked {
  from: LocalTrack;
  to: LocalTrack;
  setting: TransitionStyle;
  style: PlayedStyle;
  /** Where a beat of the next song is, in seconds, once that's known. */
  beatAt?: number;
  /** Whether anyone looked for it. */
  searched?: boolean;
}

const VOLUME_KEY = "glint_local_volume";
/** After this many songs in a row that can't be played, the player waits. */
const MAX_BROKEN = 3;

/** Plays local audio files on desktop. Lives in the main window only. */
export class LocalPlayer implements LocalPlayerApi {
  private queue = new LocalQueue<LocalTrack>();
  /** The song that plays. */
  private deck: Deck;
  /** Holds the next song, or the last one while it fades out. */
  private spare: Deck;
  private saver = new QueueSaver(this.queue);
  private callbacks: LocalPlayerCallbacks;
  private wantsPlay = false;
  /** What the listener picked, from 0 to 1. The audio elements' own volume also has ReplayGain in it. */
  private volume: number;
  private sound = DEFAULT_SOUND;
  private effects = NO_EFFECTS;
  /** Only made once something needs it. */
  private rack: SoundRack | null = null;
  /** The song's tempo, for effects that follow the beat. */
  private bpm: number | null = null;
  /** 1 at the normal speed. Less while the tape stops. */
  private tape = 1;
  private tapeTimer: number | undefined;
  /** Starts the next song on time. */
  private startTimer: number | undefined;
  /** While one song turns into the next. */
  private run: TransitionRun | null = null;
  private picked: Picked | null = null;
  private lastStyle: PlayedStyle | null = null;
  private listener: BeatListener | null = null;
  /** A build-up that someone holds, or whose drop is about to come. */
  private build: { up: BuildUp; ear: BeatListener; beat: number; dropTimer?: number } | null = null;
  /** Until then, the echo keeps the last song's beat. */
  private echoTimer: number | undefined;
  private emittedAt = 0;
  /** Someone's hand is on the record. */
  private scratching = false;
  /** Where the song was when someone last asked whether it's heard. */
  private looked: { audio: HTMLMediaElement; at: number } | null = null;
  /** Plays on without a sound. */
  private muted = false;
  /** For the sleep timer, on top of the other volumes. */
  private sleepFade = new FadeOut(() => this.applyVolume());
  private soft = new SoftSwitch(() => this.applyVolume());
  /** For the alarm, which starts quietly. Also on top. */
  private rise = 1;
  /** What someone who conducts wants, on top of the speed and volume that are set. */
  private baton = { speed: 1, level: 1, told: 1 };

  private host = {
    rack: () => {
      this.needRack();
      return this.rack;
    },
    deck: () => this.deck,
    bpm: () => this.bpm,
    rate: () => this.rate,
    playing: () => this.wantsPlay,
    effects: () => this.effects,
    prepare: () => this.applyRate(),
  };
  /** Pieces of the song to play by hand. */
  readonly pads = new PadBoard(this.host);
  /** Sung words to put together. */
  readonly words = new WordBoard(this.host);
  /** The song's bars in another order. */
  readonly bars = new BarDealer(this.host);
  /** An instrument that knows the song's key and beat. */
  readonly along = new PlayAlong(this.host);
  readonly gate = new StepGate(this.host);
  /** On the record that plays, to scratch it or to turn it back. */
  private hand = new RecordHand({ rack: this.host.rack, deck: () => this.deck, onSound: () => this.soundUnderHand(), onSilence: (reason) => this.cantTurnBack(reason) });
  private rewinding = false;
  /** Two records to mix by hand. While they're open, songs don't follow each other by themselves. */
  readonly decks = new TwoDecks({
    rack: this.host.rack,
    main: () => this.deck,
    other: () => this.spare,
    next: () => this.queue.peekNext(false),
    rate: () => this.rate,
    playing: () => this.wantsPlay,
    toggle: () => this.toggle(),
    settle: () => this.settle(),
    handOver: () => this.handOver(),
    apply: () => {
      this.applyRate();
      this.applyVolume();
    },
  });

  constructor(callbacks: LocalPlayerCallbacks) {
    this.callbacks = callbacks;
    const saved = Number(localStorage.getItem(VOLUME_KEY) ?? 80);
    this.volume = Number.isFinite(saved) ? Math.max(0, Math.min(100, saved)) / 100 : 0.8;
    const makeDeck = () => new Deck({
      onChange: (deck) => {
        this.applyVolume();
        if (deck !== this.deck) return;
        if (deck.positionMs > 0) this.queue.forgetBroken();
        this.watchEnd();
        this.emit();
      },
      // A hand on the record can also push it past its end
      onEnd: (deck) => deck === this.deck && !this.scratching && !this.turnsBack && !this.decks.ended() && this.advance(true),
      onFail: (deck) => deck === this.deck && this.skipBroken(),
    });
    this.deck = makeDeck();
    this.spare = makeDeck();
    this.registerMediaKeys();
    window.addEventListener(SCRATCH_EVENT, (e) => this.scratch((e as CustomEvent<ScratchDetail>).detail.speed));
  }

  state(): LocalPlayerState {
    const { current, upcoming, history, unheard, shuffle, repeat, canUndo } = this.queue;
    return {
      current,
      upcoming,
      history,
      unheard,
      recent: this.queue.recent(RECENT_SHOWN),
      shuffle,
      repeat,
      canUndo,
      isPlaying: Boolean(current) && this.wantsPlay,
      positionMs: Math.max(0, Math.floor(this.placeMs - this.delayMs)),
      durationMs: this.deck.track ? this.deck.durationMs : current?.durationMs ?? 0,
      volume: Math.round(this.volume * 100),
      speed: this.speedNow,
    };
  }

  /** The song runs backwards, and will go on from wherever it gets. */
  private get turnsBack(): boolean {
    return this.rewinding && this.hand.heard && !this.pads.remixing;
  }

  private get placeMs(): number {
    return this.turnsBack ? (this.hand.position ?? 0) * 1000 : this.deck.positionMs;
  }

  /** How far the song is ahead of what can be heard. */
  private get delayMs(): number {
    return this.wantsPlay && !this.deck.audio.paused ? (this.rack?.delay ?? 0) * 1000 * this.speedNow : 0;
  }

  /** How fast the song moves right now. While the next song waits for its start, that's as good as not at all. */
  private get speedNow(): number {
    if ((this.run && !this.run.started) || this.turnsBack) return MIN_RATE;
    return Math.max(MIN_RATE, Math.min(4, this.rate * this.tape * this.deck.rate));
  }

  // The queue tells entries apart by object, so each one gets its own copy

  play(tracks: LocalTrack[], { startIndex, shuffle, undo = true }: PlayOptions = {}) {
    const entries = tracks.map((t) => ({ ...t }));
    const { positionMs, isPlaying } = this.state();
    const first = this.queue.replace(entries, { positionMs, isPlaying }, startIndex, shuffle);
    if (!undo) this.queue.forgetLastQueues();
    if (first) this.playCurrent();
  }

  /** Carries on with a queue from last time. */
  restore(saved: SavedQueue, positionMs: number) {
    if (this.queue.restore({ ...saved, songs: saved.songs.map((t) => ({ ...t })) })) this.playCurrent(positionMs);
  }

  append(tracks: LocalTrack[]) {
    this.queue.append(tracks.map((t) => ({ ...t })));
    this.emit();
  }

  playNext(tracks: LocalTrack[]) {
    this.queue.playNext(tracks.map((t) => ({ ...t })));
    this.emit();
  }

  /** Stops playback and forgets the queue. */
  stop() {
    this.wantsPlay = false;
    this.sleepFade.stop();
    this.saver.flush();
    this.queue.clear();
    this.settle();
    this.stopListening();
    this.restEcho();
    window.clearInterval(this.tapeTimer);
    this.tape = 1;
    this.scratching = false;
    this.endBuild(false);
    this.pads.forget();
    this.words.forget();
    this.bars.forget();
    this.decks.close(true);
    this.rack?.hold(null);
    this.deck.close();
    this.spare.close();
    this.applyRate();
    this.rack?.rest();
    if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
  }

  toggle() {
    this.wantsPlay = !this.wantsPlay;
    const { softly } = this;
    if (this.wantsPlay) {
      const from = this.deck.audio.paused ? 0 : this.soft.level;
      this.startAudio();
      this.decks.resumed();
      if (softly) this.soft.go(from, 1);
    } else {
      const pause = () => {
        this.decks.paused();
        this.pauseAudio();
      };
      if (softly) this.soft.go(this.soft.level, 0, pause);
      else pause();
    }
    // After pausing, so the music doesn't get loud again for a moment
    this.sleepFade.stop();
    this.emit();
  }

  /** Not while something else already changes the volume, at the very end of a song, or where timers are late. */
  private get softly(): boolean {
    if (typeof document === "undefined" || document.hidden) return false;
    const leftMs = this.deck.durationMs - this.deck.positionMs;
    return !this.run && this.rise === 1 && this.sleepFade.level === 1 && !this.scratching && (this.deck.durationMs <= 0 || leftMs > SOFT_END_MS);
  }

  fadeOut(ms: number, onStop: () => void) {
    this.sleepFade.start(ms, onStop);
  }

  endFade() {
    this.sleepFade.end();
  }

  setRise(level: number) {
    this.rise = level;
    this.applyVolume();
  }

  /** Whether the song moved since the last time someone asked. One that was paused in the middle can be stuck there, without a sound. */
  isHeard(): boolean {
    const { audio } = this.deck;
    const last = this.looked;
    this.looked = { audio, at: audio.currentTime };
    if (!this.wantsPlay || audio.paused || audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return false;
    if (this.rack && this.rack.context.state !== "running") return false;
    return last?.audio === audio && last.at !== audio.currentTime;
  }

  next() {
    if (this.decks.skip()) return;
    const next = this.queue.peekNext(false);
    const plan = next && this.skipPlan(next);
    if (plan) this.blend(next, plan, false);
    else this.advance(false);
  }

  previous() {
    if (this.deck.positionMs > 4000 || !this.queue.previous()) this.seek(0);
    else this.playCurrent();
  }

  jumpTo(index: number) {
    if (this.queue.jumpTo(index)) this.playCurrent();
  }

  removeAt(index: number) {
    this.queue.removeAt(index);
    this.emit();
  }

  move(from: number, to: number) {
    this.queue.move(from, to);
    this.emit();
  }

  clearUpcoming() {
    this.queue.clearUpcoming();
    this.emit();
  }

  undo() {
    const { wantsPlay } = this;
    const place = this.queue.undo();
    if (place) {
      this.playCurrent(place.positionMs);
      // It was paused before, or someone paused since then
      if (!place.isPlaying || !wantsPlay) {
        this.wantsPlay = false;
        this.pauseAudio();
      }
    }
    this.emit();
  }

  forgetLastQueues() {
    this.queue.forgetLastQueues();
    this.emit();
  }

  upNext(): LocalTrack[] {
    const { current, upcoming } = this.queue;
    return current ? [current, ...upcoming] : [];
  }

  seek(positionMs: number) {
    this.settle();
    this.deck.seek(Math.max(0, positionMs / 1000));
    this.emit();
  }

  setVolume(percent: number) {
    this.volume = Math.max(0, Math.min(100, percent)) / 100;
    this.applyVolume();
    keep(VOLUME_KEY, String(Math.round(percent)));
    this.emit();
  }

  /** For the web demo, which starts without sound. */
  setMuted(muted: boolean) {
    this.muted = muted;
    this.applyMute();
    // The browser may have held the song back until now
    if (this.wantsPlay) this.startAudio();
  }

  private applyMute() {
    const { muted } = this;
    // After the effects, so meters still hear the song
    for (const { audio } of [this.deck, this.spare]) audio.muted = muted && !this.rack;
    this.rack?.setMuted(muted);
    this.run?.setLoudness(this.loudness);
  }

  setSound(sound: SoundSettings) {
    this.sound = sound;
    this.applyVolume();
    this.applyRate();
    this.applyBeat();
    // Made right away, because the song has to be opened again for it. In the middle of a transition that would be heard.
    if (sound.equalizer || (sound.crossfade > 0 && sound.transition !== "smooth")) this.needRack();
    this.rack?.setEqualizer(sound.equalizer);
    this.watchEnd();
    this.emit();
  }

  setEffects(effects: Effects) {
    this.effects = effects;
    if (changesSound(effects)) this.needRack();
    this.rack?.setEffects(effects);
    this.gate.set(effects.gate);
    this.applyRate();
    this.applyBeat();
    this.watchEnd();
    this.emit();
  }

  conduct(speed: number, level: number) {
    const { baton } = this;
    if (level !== baton.level) {
      baton.level = level;
      this.applyVolume();
    }
    // Every change is a small seam in the sound, so the tiniest ones wait
    if (Math.abs(speed - baton.speed) < 0.004 && speed !== 1) return;
    if (speed === baton.speed) return;
    baton.speed = speed;
    this.applyRate();
    // Lyrics and everything else that runs along has to know
    if (Math.abs(speed - baton.told) < 0.01 && speed !== 1) return;
    baton.told = speed;
    this.applyBeat();
    this.watchEnd();
    this.emit();
  }

  /** Lasts until it's called with null. */
  hold(effect: HoldEffect | null) {
    if (effect && effect !== "tape-stop") this.needRack();
    this.rack?.hold(effect);
    if (effect === "build-up") this.startBuild();
    // Another effect took over, or it was let go
    else if (this.build && this.build.dropTimer === undefined) this.endBuild(effect === null);
    if (effect === "rewind") return this.startRewind();
    this.endRewind();
    this.moveTape(effect === "tape-stop" ? 0 : 1);
  }

  private startBuild() {
    if (!this.rack || !this.wantsPlay) return;
    this.endBuild(false);
    this.build = { up: this.rack.buildUp(this.loudness), ear: new BeatListener(this.rack, this.deck), beat: beatMs(this.bpm) / this.rate / 1000 };
    tellBuild("up", this.build.beat * BUILD_BEATS * 1000);
  }

  /** The drop comes with the song's next beat, or with one counted from the start when the song's beat isn't clear. */
  private endBuild(drop: boolean) {
    const { build, bpm, rate } = this;
    if (!build) return;
    const { up, ear, beat, dropTimer } = build;
    window.clearTimeout(dropTimer);
    ear.stop();
    if (!drop || up.beats < SHORTEST_BEATS) {
      this.build = null;
      up.cancel();
      tellBuild("off", 0);
      return;
    }
    const beatAt = bpm && ear.deck === this.deck ? ear.beatAt(bpm) : null;
    const next = bpm && beatAt !== null ? secondsToBeat({ bpm, beatAt, rate }, this.deck.audio.currentTime) : (1 - (up.beats % 1)) * beat;
    const wait = dropWait(next, beat);
    up.drop(wait);
    build.dropTimer = window.setTimeout(() => {
      this.build = null;
      tellBuild("drop", beat * 1000);
    }, (wait + (this.rack?.delay ?? 0)) * 1000);
  }

  setBpm(bpm: number | null) {
    this.bpm = bpm;
    this.applyBeat();
  }

  private applyBeat() {
    if (this.run?.plan.tail || this.echoTimer !== undefined) return;
    this.rack?.setBeat(beatMs(this.bpm) / this.rate);
  }

  /** `speed` is how fast the record is pushed, 1 is how fast it turns by itself. Null lets go of it. */
  private scratch(speed: number | null) {
    if (speed !== null && !this.scratching) {
      this.endRewind();
      this.settle();
      // Nothing of it is heard while the song is paused
      if (this.wantsPlay) this.needRack();
    }
    this.scratching = speed !== null;
    if (speed === null) this.hand.release();
    else if (this.wantsPlay && this.rack) this.hand.turn(speed * this.rate);
    this.deck.bends = this.scratching;
    this.deck.rate = speed === null ? 1 : Math.max(MIN_RATE, speed);
    // Until the song can be heard backwards, there's only the sound of the needle
    this.deck.fade = speed === null ? 1 : this.hand.heard ? 0 : Math.min(1, Math.max(0, speed * 4));
    setNeedle(this.hand.heard ? QUIET_NEEDLE : 1);
    this.applyRate();
    this.applyVolume();
    // It was pushed past its end, where it would begin again
    if (speed === null && this.wantsPlay && this.deck.audio.ended) return this.advance(true);
    if (speed === null && this.wantsPlay) this.deck.play();
    if (speed === null || performance.now() - this.emittedAt > SPEED_NEWS_MS) this.emit();
  }

  private soundUnderHand() {
    this.deck.fade = 0;
    if (this.rewinding) {
      this.hand.turn(-this.rate, TURN_BACK_SECONDS);
      this.moveTape(1);
    }
    this.applyVolume();
  }

  /** Reads the song ahead of time, while there's a button to turn it back. */
  expectRewind(expected: boolean) {
    this.hand.expect(expected);
  }

  /** The record runs backwards until it's let go. */
  private startRewind() {
    if (!this.rack || !this.wantsPlay || this.scratching || this.rewinding) return;
    this.settle();
    this.rewinding = true;
    // Until the song is read it plays on. Slowing down for that long would be a tape stop.
    this.moveTape(1);
    this.hand.turn(this.rate);
  }

  private cantTurnBack(reason: "too-long" | "unreadable") {
    if (!this.rewinding) return;
    const title = this.deck.track?.title;
    this.endRewind();
    this.callbacks.onNotice(reason === "too-long" ? "Songs over 12 minutes can't run backwards" : `Glint can't play “${title}” backwards`);
  }

  private endRewind() {
    if (!this.rewinding) return;
    this.rewinding = false;
    const { heard } = this.hand;
    const at = this.hand.release();
    // A remix counts on the song's places, so there it's as if nothing had happened
    if (heard && at !== null && !this.pads.remixing) {
      this.deck.seek(at);
      // It may have been over in the meantime, which nobody heard
      if (this.wantsPlay) this.deck.play();
    }
    this.deck.fade = 1;
    this.watchEnd();
    this.applyVolume();
    this.moveTape(1);
    this.emit();
  }

  /** Where the sound goes through, for meters. Null until something needs it. */
  soundRack(): SoundRack | null {
    return this.rack;
  }

  openRack() {
    this.needRack();
  }

  /** How fast songs play, without the tape effect. */
  private get rate(): number {
    return this.sound.speed * this.effects.tempo * this.baton.speed;
  }

  private applyRate() {
    for (const { audio, rate: part, bends } of [this.deck, this.spare]) {
      // Browsers can't go slower, so the end of a tape stop is only quieter
      const rate = Math.max(MIN_RATE, Math.min(4, this.rate * this.tape * part));
      audio.preservesPitch = !this.effects.pitchFollowsSpeed && this.tape === 1 && !bends;
      // A new song starts at the default speed
      audio.defaultPlaybackRate = rate;
      audio.playbackRate = rate;
    }
    // Pieces of the song would get deeper when it's slower. Songs only do that when someone wants it.
    const pitch = this.effects.pitchFollowsSpeed ? 0 : -12 * Math.log2(this.rate);
    this.rack?.setPadPitch(this.pads.ready || this.words.ready ? pitch : 0);
    this.bars.setPitch(pitch);
  }

  private moveTape(to: 0 | 1) {
    window.clearInterval(this.tapeTimer);
    if (this.tape === to) return;
    const from = this.tape;
    const startedAt = performance.now();
    const lengthMs = to === 0 ? TAPE_STOP_MS : TAPE_START_MS;
    this.tapeTimer = window.setInterval(() => {
      const part = Math.min(1, (performance.now() - startedAt) / lengthMs);
      this.tape = from + (to - from) * part;
      if (part === 1) window.clearInterval(this.tapeTimer);
      this.applyRate();
      this.applyVolume();
      this.watchEnd();
      if (part === 1 || performance.now() - this.emittedAt > SPEED_NEWS_MS) this.emit();
    }, 30);
  }

  private needRack() {
    if (this.rack) return;
    this.settle();
    this.spare.close();
    try {
      const rack = new SoundRack();
      rack.setEqualizer(this.sound.equalizer);
      rack.setBeat(beatMs(this.bpm) / this.rate);
      for (const deck of [this.deck, this.spare]) {
        // Without this, the webview silences files from the asset protocol
        deck.audio.crossOrigin = "anonymous";
        deck.readsWhole = !RACK_CAN_STREAM;
        rack.add(deck.audio);
      }
      this.rack = rack;
      this.applyMute();
    } catch (e) {
      console.warn("Couldn't start the sound effects:", e);
      return;
    }
    // The song has to be opened again to allow it
    this.deck.reopen();
    if (this.wantsPlay) this.rack.resume();
  }

  toggleShuffle() {
    this.queue.setShuffle(!this.queue.shuffle);
    this.emit();
  }

  setRepeat(mode: LocalRepeat) {
    this.queue.repeat = mode;
    this.emit();
  }

  private applyVolume() {
    for (const deck of [this.deck, this.spare]) {
      deck.level = evenedVolume(this.volume, this.sound.evenVolume, deck.gain) * this.sleepFade.level * this.rise * this.soft.level * this.baton.level * Math.min(1, this.tape * 4);
      deck.audio.volume = deck.level * deck.fade;
    }
    this.hand.setVolume(this.deck.level);
    this.run?.setLoudness(this.loudness);
    // Pieces that go around can play for a long time
    const { volume } = this.deck.audio;
    this.pads.setVolume(volume);
    this.words.setVolume(volume);
  }

  /** The volume of sounds that aren't part of a song. */
  private get loudness(): number {
    return this.muted ? 0 : evenedVolume(this.volume, this.sound.evenVolume, null) * this.sleepFade.level * this.rise;
  }

  private emit() {
    if (!this.queue.current) return;
    this.emittedAt = performance.now();
    const state = this.state();
    this.saver.note(state.positionMs, state.isPlaying);
    this.callbacks.onChange(state);
    this.decks.check();
  }

  private advance(auto: boolean) {
    if (this.queue.next(auto)) {
      this.playCurrent();
      return;
    }
    // End of the queue: stay on the last track, paused at the start
    this.wantsPlay = false;
    this.pauseAudio();
    this.seek(0);
  }

  private playCurrent(positionMs = 0) {
    const track = this.queue.current;
    if (!track) return;
    this.settle();
    this.stopListening();
    this.wantsPlay = true;
    // Silence the previous song while the new file is being opened
    this.deck.pause();
    if (this.spare.track === track && this.spare.ready) {
      this.swapDecks();
      this.spare.close();
    } else {
      void this.deck.open(track, positionMs / 1000);
    }
    this.startAudio();
    this.publishMetadata(track);
    this.decks.replaced();
    this.emit();
  }

  /** The other deck's song becomes the current one, wherever it was in the queue. Both play on. */
  private handOver() {
    const { track } = this.spare;
    if (!track) return;
    this.queue.lead(track);
    this.stopListening();
    this.swapDecks();
    this.publishMetadata(track);
    this.emit();
  }

  private swapDecks() {
    [this.deck, this.spare] = [this.spare, this.deck];
    this.applyVolume();
  }

  private pauseAudio() {
    this.settle();
    this.endBuild(false);
    this.pads.stop();
    this.words.stop();
    this.deck.pause();
    this.soft.stop();
    this.endRewind();
    this.rack?.rest();
  }

  private startAudio() {
    this.soft.stop();
    this.rack?.resume();
    // The music server may be back
    if (this.deck.blocked) this.deck.reopen();
    // So may the drive with the songs
    else if (!this.deck.track && this.queue.current) void this.deck.open(this.queue.current);
    this.deck.play();
  }

  // ---- From one song to the next ----

  /** Opens the next song before the end of this one, and starts it on time. */
  private watchEnd() {
    window.clearTimeout(this.startTimer);
    const { track } = this.deck;
    if (!this.wantsPlay || !track || track !== this.queue.current || this.run || this.decks.on || this.rewinding) return;
    const { crossfade } = this.sound;
    // Without a known length, the song says itself when it's over
    if (this.deck.durationMs <= 0) return;
    const leftMs = (this.deck.durationMs - this.deck.positionMs) / this.rate;
    const next = this.queue.peekNext(true);
    const forSkipping = crossfade > 0 && this.deck.positionMs > SKIP_READY_MS && next && !isServerPath(next.path);
    if (!forSkipping && leftMs > crossfade * 1000 + OPEN_EARLY_MS) return;

    if (this.spare.track !== next) {
      // The queue may have changed since the last look
      if (next) void this.spare.open(next);
      else this.spare.close();
    }
    if (!next || !this.spare.ready) return;
    const seconds = crossfadeSeconds(
      crossfade,
      { track, seconds: this.deck.durationMs / 1000 / this.rate },
      { track: next, seconds: this.spare.durationMs / 1000 / this.rate }
    );
    if (seconds > 0 && leftMs < crossfade * 1000 + LISTEN_MS) this.findBeats(this.pick(track, next));
    // While a hand or the tape effect holds the song, nobody knows when it ends
    if (this.scratching || this.tape !== 1) return;
    const makePlanNow = () => (seconds > 0 ? this.plan(track, next, seconds) : gaplessPlan(FINISH_MS));
    const waitMs = leftMs - makePlanNow().leadMs;
    // The position comes in a few times a second, so there's a closer look before the end
    if (waitMs < 400) this.startTimer = window.setTimeout(() => this.blend(next, makePlanNow(), true), Math.max(0, waitMs));
  }

  /** The same style until the songs or the setting change. */
  private pick(from: LocalTrack, to: LocalTrack): Picked {
    const setting = this.sound.transition;
    const { picked } = this;
    if (picked?.from === from && picked.to === to && picked.setting === setting) return picked;
    // Changing the speed would change the pitch too
    const canMatch = !this.effects.pitchFollowsSpeed;
    let style: PlayedStyle = "smooth";
    if (this.rack) style = setting === "auto" ? pickStyle(from, to, this.lastStyle, canMatch) : setting;
    if (style === "beat" && !(canMatch && matchTempo(from.bpm, to.bpm))) style = "sweep";
    return (this.picked = { from, to, setting, style });
  }

  private plan(from: LocalTrack, to: LocalTrack, seconds: number, quick = false): TransitionPlan {
    const { style, beatAt } = this.pick(from, to);
    // Every other sweep takes away the highs
    const options = { seconds, quick, beatMs: beatMs(from.bpm ?? this.bpm) / this.rate, highs: this.queue.history.length % 2 === 1 };
    const tempo = matchTempo(from.bpm, to.bpm);
    if (style !== "beat" || !tempo) return makePlan(style, options);
    // Too short to hear that the beats fit
    if (quick || seconds * 1000 < options.beatMs * 4) return makePlan("sweep", options);
    const waitMs = waitForBeat(this.endingGrid(from), this.deck.positionMs / 1000, this.startingGrid(to, tempo, beatAt)) * 1000;
    return makePlan("beat", { ...options, tempo, waitMs });
  }

  /**
   * Where the beats are is a guess: tags only have the tempo, so it's taken from what was just heard. When that isn't
   * clear, the first beat is thought to be at the very start of the song.
   */
  private endingGrid(track: LocalTrack): Grid {
    const bpm = track.bpm!;
    const heard = this.listener?.deck === this.deck ? this.listener.beatAt(bpm) : null;
    return { bpm, beatAt: heard ?? 0, rate: this.rate };
  }

  private startingGrid(track: LocalTrack, tempo: number, beatAt?: number): Grid {
    return { bpm: track.bpm!, beatAt: beatAt ?? 0, rate: this.rate * tempo };
  }

  /** Looks for the beats of both songs ahead of time. */
  private findBeats(picked: Picked) {
    if (picked.style !== "beat" || !this.rack) return;
    this.listener ??= new BeatListener(this.rack, this.deck);
    // The next song can still change while this one is being listened to
    if (picked.searched) return;
    picked.searched = true;
    void findFirstBeat(this.rack, this.spare, picked.to.bpm!).then((at) => (picked.beatAt = at ?? picked.beatAt));
  }

  private stopListening() {
    this.endRewind();
    this.listener?.stop();
    this.listener = null;
  }

  /** The short version of a transition, or null when the next song can't start right now. */
  private skipPlan(next: LocalTrack): TransitionPlan | null {
    const { track, audio } = this.deck;
    if (!this.wantsPlay || !track || this.run || this.sound.crossfade <= 0 || this.tape !== 1 || this.scratching) return null;
    if (audio.paused || this.spare.track !== next || !this.spare.ready) return null;
    return this.plan(track, next, this.sound.crossfade, true);
  }

  /** Moves on while the last song still plays its end. */
  private blend(next: LocalTrack, plan: TransitionPlan, auto: boolean) {
    if (!this.wantsPlay || this.queue.peekNext(auto) !== next || this.spare.track !== next || !this.spare.ready) return;
    const from = this.deck.track!;
    const tempo = plan.style === "beat" ? matchTempo(from.bpm, next.bpm) : null;
    const grids = tempo ? { ending: this.endingGrid(from), starting: this.startingGrid(next, tempo, this.picked?.beatAt) } : undefined;
    window.clearTimeout(this.startTimer);
    this.stopListening();
    this.restEcho();
    // The echo keeps the ending song's beat, also once the next one says its own
    if (plan.tail) this.rack?.setBeat(beatMs(from.bpm ?? this.bpm) / this.rate);
    this.queue.next(auto);
    this.swapDecks();
    this.run = new TransitionRun({
      plan,
      ending: this.spare,
      starting: this.deck,
      rack: this.rack,
      loudness: this.loudness,
      grids,
      onStep: () => {
        this.applyRate();
        this.applyVolume();
        // Others count on by themselves, but the next song doesn't move yet
        if (this.run && !this.run.started && performance.now() - this.emittedAt > WAITING_MS) this.emit();
      },
      onStart: () => {
        this.startAudio();
        // Not while it's still being made
        if (this.run) this.emit();
      },
      onDone: () => this.settle(),
    });
    if (!plan.gapless) {
      this.lastStyle = plan.style;
      announce(plan, "start");
    }
    this.publishMetadata(next);
    this.emit();
  }

  /** Ends a transition right away, leaving only the song that plays. */
  private settle() {
    window.clearTimeout(this.startTimer);
    const { run } = this;
    if (!run) return;
    this.run = null;
    run.stop();
    this.spare.close();
    this.applyRate();
    this.applyVolume();
    if (run.plan.tail) this.echoTimer = window.setTimeout(() => this.restEcho(), ECHO_REST_MS);
    if (!run.started && this.wantsPlay) this.startAudio();
    if (!run.plan.gapless) announce(run.plan, "end");
  }

  /** Back to a normal echo, on the beat of the song that plays. */
  private restEcho() {
    if (this.echoTimer === undefined) return;
    window.clearTimeout(this.echoTimer);
    this.echoTimer = undefined;
    this.rack?.setTail(false);
    this.applyBeat();
  }

  private skipBroken() {
    const track = this.queue.current;
    if (!track) return;
    if (this.deck.blocked) {
      // Every other song on the server would fail too, so the queue waits here
      this.wantsPlay = false;
      this.pauseAudio();
      this.callbacks.onError(this.deck.blocked.message);
      this.emit();
      return;
    }
    if (this.deck.damaged) {
      // Most of it can be heard, so it stays in the queue
      this.callbacks.onError(`“${track.title}” has a damaged spot, so Glint couldn't play it to the end.`);
      this.advance(false);
      // Pressing play opens it again
      if (!this.wantsPlay) this.deck.close();
      return;
    }
    const next = this.queue.discardCurrent();
    const count = this.queue.brokenCount;
    this.callbacks.onError(
      count === 1
        ? isServerPath(track.path)
          ? `Can't play “${track.title}”. The music server doesn't have it anymore or can't send it.`
          : `Can't play “${track.title}”. The file is missing or its format isn't supported.`
        : count < MAX_BROKEN
          ? `Can't play ${count} songs. The files are missing or their format isn't supported.`
          : `Can't play ${count} songs in a row, so Glint paused. If they're on another drive, connect it and press play.`
    );
    if (next && count < MAX_BROKEN) {
      this.playCurrent();
      return;
    }
    // More of the same is likely, such as after a drive was unplugged. The queue stays, to go on later.
    this.queue.restoreBroken();
    this.wantsPlay = false;
    this.pauseAudio();
    this.deck.close();
    this.publishMetadata(this.queue.current!);
    this.emit();
  }

  private publishMetadata(track: LocalTrack) {
    if (!("mediaSession" in navigator)) return;
    const { title, artist, album } = track;
    navigator.mediaSession.metadata = new MediaMetadata({ title, artist, album });
    void loadLocalCover(track).then((src) => {
      if (!src || this.queue.current !== track) return;
      navigator.mediaSession.metadata = new MediaMetadata({ title, artist, album, artwork: [{ src }] });
    });
  }

  private registerMediaKeys() {
    if (!("mediaSession" in navigator)) return;
    const on = (action: MediaSessionAction, handler: MediaSessionActionHandler) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // action not supported by this webview
      }
    };
    on("play", () => !this.wantsPlay && this.toggle());
    on("pause", () => this.wantsPlay && this.toggle());
    on("nexttrack", () => this.callbacks.onNext());
    on("previoustrack", () => this.callbacks.onPrevious());
    on("seekto", (d) => d.seekTime !== undefined && this.callbacks.onSeek(d.seekTime * 1000));
  }
}

function announce({ style, ms, startsAt }: TransitionPlan, phase: TransitionDetail["phase"]) {
  window.dispatchEvent(new CustomEvent<TransitionDetail>(TRANSITION_EVENT, { detail: { style, ms, startsAt, phase } }));
}

function tellBuild(phase: BuildDetail["phase"], ms: number) {
  window.dispatchEvent(new CustomEvent<BuildDetail>(BUILD_EVENT, { detail: { phase, ms } }));
}
