/** Keeps this person's effects the same as everyone's in the Jam, and sends on what they change when they may. */
import { type HoldEffect, MOODS } from "@/lib/local/effects";
import { useAppStore } from "@/store/appStore";
import { guardEffects, useEffectsStore } from "@/store/effectsStore";
import { djName, hasEffects, isHost, isJamOn, useJamStore } from "@/store/jamStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";
import { changesIn, type EffectsChange, type EffectsNow, type JamEffects, movesSong, NO_SHARED, readHold, type SharedEffects, toSharedEffects, withShared } from "./jamEffects";
import type { ClientMessage } from "./protocol";

/** Turning a knob sends this often. The server takes 5 messages a second. */
const SEND_EVERY_MS = 250;
/** What someone turns themselves isn't moved by their own change coming back late. */
const OWN_MS = 1000;

interface Jam {
  /** Undefined while the Jam's server doesn't know shared effects. */
  effects(): JamEffects | undefined;
  you(): number | null;
  may(): boolean;
  send(message: ClientMessage): void;
  /** They tried, but aren't the DJ. */
  refuse(): void;
  /** The song itself is held or turned back. */
  rests(on: boolean): void;
}

const ownSpeed = () => useAppStore.getState().playbackSpeed;
class EffectsLink {
  /** What was on before the Jam. */
  private readonly before: EffectsNow;
  private pending: EffectsChange = {};
  private timer = 0;
  private again = 0;
  private sentAt = 0;
  private readonly touched = new Map<string, number>();
  private speed = ownSpeed();
  private readonly stopSpeed: () => void;
  private readAhead = false;
  /** Whether the Jam ever had a say here. */
  private took = false;
  private holding = false;

  constructor(private readonly jam: Jam) {
    const { effects, mood } = useEffectsStore.getState();
    this.before = { effects, mood };
    guardEffects({ change: (now, next) => this.change(now, next), hold: (effect, before) => this.hold(effect, before) });
    this.stopSpeed = useAppStore.subscribe(({ playbackSpeed }) => playbackSpeed !== this.speed && this.speedChanged(playbackSpeed));
  }

  /** Someone who starts a Jam brings along what they have on. */
  bring() {
    if (!this.jam.effects() || !this.jam.may()) return;
    this.queue(changesIn(NO_SHARED, toSharedEffects(useEffectsStore.getState(), this.speed)));
  }

  /** Something about the Jam changed. */
  sync() {
    const room = this.jam.effects();
    if (!room) return;
    this.took = true;
    const may = this.jam.may();
    if (!may) this.forget();
    const store = useEffectsStore.getState();
    const mine = toSharedEffects(store, this.speed);
    const target: SharedEffects = { ...NO_SHARED, ...room.on };
    const late = performance.now() - OWN_MS;
    let kept = false;
    for (const key of Object.keys(target) as (keyof SharedEffects)[]) {
      if (key in this.pending || (this.touched.get(key) ?? -Infinity) > late) {
        Object.assign(target, { [key]: mine[key] });
        kept = true;
      }
    }
    // Two people may have turned the same knob
    window.clearTimeout(this.again);
    if (kept) this.again = window.setTimeout(() => this.sync(), OWN_MS + 100);
    if (Object.keys(changesIn(mine, target)).length > 0) store.take(withShared(store.effects, target, this.speed));

    const { held } = room;
    if (this.holding || held?.by === this.jam.you()) return;
    // Friends need to have read the song for these too
    if (!this.readAhead && (held?.effect === "build-up" || held?.effect === "rewind")) {
      this.readAhead = true;
      usePlayerStore.getState().readAhead(true);
    }
    store.takeHeld(held?.effect ?? null);
    this.jam.rests(movesSong(held?.effect));
  }

  /** Everyone gets back what they had before. */
  stop() {
    guardEffects(null);
    this.stopSpeed();
    this.forget();
    window.clearTimeout(this.again);
    if (this.readAhead) usePlayerStore.getState().readAhead(false);
    if (!this.took) return;
    const store = useEffectsStore.getState();
    store.takeHeld(null);
    const own = withShared(store.effects, toSharedEffects(this.before, 1), 1);
    store.take(own);
  }

  private change(now: EffectsNow, next: EffectsNow): EffectsNow {
    if (!this.jam.effects()) return next;
    const [mine, wanted] = [toSharedEffects(now, this.speed), toSharedEffects(next, this.speed)];
    const change = changesIn(mine, wanted);
    if (Object.keys(change).length === 0) return next;
    if (this.jam.may()) {
      this.queue(change);
      return next;
    }
    this.jam.refuse();
    return withShared(next.effects, mine, this.speed);
  }

  private hold(effect: HoldEffect | null, before: HoldEffect | null): boolean {
    if (!this.jam.effects()) return true;
    if (effect && !this.jam.may()) {
      this.jam.refuse();
      return false;
    }
    const shared = readHold(effect);
    // The song isn't where it would be after one of these
    if (before && (!shared || movesSong(before))) {
      const positionMs = movesSong(before) ? usePlayerStore.getState().pads()?.positionMs : undefined;
      this.jam.send({ type: "hold", effect: null, ...(positionMs !== undefined && { positionMs: Math.max(0, Math.round(positionMs)) }) });
    }
    if (shared) this.jam.send({ type: "hold", effect: shared });
    this.holding = effect !== null;
    this.jam.rests(movesSong(effect));
    return true;
  }

  private speedChanged(speed: number) {
    const store = useEffectsStore.getState();
    const mine = toSharedEffects(store, this.speed);
    this.speed = speed;
    if (!this.jam.effects()) return;
    if (!this.jam.may()) {
      this.jam.refuse();
      return store.take(withShared(store.effects, mine, speed));
    }
    // Now it's their own speed that counts, times the mood's
    const tempo = MOODS.find((m) => m.id === store.mood)?.effects.tempo ?? 1;
    store.take({ effects: { ...store.effects, tempo }, mood: store.mood });
    this.queue({ tempo: toSharedEffects(useEffectsStore.getState(), speed).tempo });
  }

  private queue(change: EffectsChange) {
    const keys = Object.keys(change);
    if (keys.length === 0) return;
    Object.assign(this.pending, change);
    const now = performance.now();
    for (const key of keys) this.touched.set(key, now);
    if (this.timer) return;
    const wait = this.sentAt + SEND_EVERY_MS - now;
    if (wait <= 0) this.flush();
    else this.timer = window.setTimeout(() => this.flush(), wait);
  }

  private flush() {
    this.timer = 0;
    const change = this.pending;
    this.pending = {};
    this.sentAt = performance.now();
    this.jam.send({ type: "effects", change });
  }

  private forget() {
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.pending = {};
    this.touched.clear();
  }
}

/** For as long as the window is open. Each Jam gets a link of its own. */
export function watchJamEffects(): () => void {
  let link: EffectsLink | null = null;
  const end = () => {
    link?.stop();
    link = null;
  };
  const stop = useJamStore.subscribe((s, before) => {
    if (!isJamOn(s)) return end();
    if (!s.effects) return;
    const parts = ["effects", "members", "host", "settings", "now", "you"] as const;
    if (link && parts.every((part) => s[part] === before[part])) return;
    if (!link) {
      link = new EffectsLink({
        effects: () => useJamStore.getState().effects,
        you: () => useJamStore.getState().you,
        may: () => hasEffects(useJamStore.getState()),
        send: (message) => useJamStore.getState().send(message),
        refuse: () => useMessageStore.getState().show(`${djName(useJamStore.getState()) ?? "Someone else"} is the DJ, so only they can change the effects.`),
        rests: (on) => useJamStore.getState().rests(on),
      });
      // A Jam that someone just started
      if (isHost(s) && s.members.length === 1 && Object.keys(s.effects.on).length === 0) link.bring();
    }
    link.sync();
  });
  return () => {
    stop();
    end();
  };
}
