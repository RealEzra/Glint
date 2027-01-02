import { invoke, listen } from "@/lib/ipc";
import { create } from "zustand";
import { type Alarm, nextRing, readAlarm, TRY_RISE_MS } from "@/lib/alarm/alarm";
import { chime } from "@/lib/alarm/chime";
import { Ring, type Ringing } from "@/lib/alarm/ring";
import { alarmSongs } from "@/lib/alarm/songs";
import { mayReach } from "@/lib/dev/simulating";
import { keep } from "@/lib/keep";
import { isDemoMode, isMainWindow } from "@/lib/runtime";
import { type Message, QUEUE_MESSAGE, useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

const KEY = "glint_alarm_v1";
/** It still rings when the computer woke up a little later. After that, it only says that it couldn't. */
const LATE_MS = 10 * 60_000;
const TICK_MS = 1000;

/** Android would need an alarm of its own system, because it puts apps to sleep. */
export const canWake = () => isMainWindow() || isDemoMode();

interface AlarmStore {
  alarm: Alarm;
  ringing: Ringing;
  /** When it should have rung, but the computer slept or Glint wasn't open. */
  missedAt: number | null;
  change: (patch: Partial<Omit<Alarm, "nextAt">>) => void;
  /** Rings now, and gets louder within seconds. */
  tryOut: () => void;
  snooze: () => void;
  stop: () => void;
  keepPlaying: () => void;
  forgetMissed: () => void;
}

const readSaved = (): Alarm => {
  try {
    return readAlarm(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return readAlarm(null);
  }
};

export const useAlarmStore = create<AlarmStore>((set, get) => ({
  alarm: readSaved(),
  ringing: { kind: "off" },
  missedAt: null,
  change: (patch) => {
    const alarm = { ...get().alarm, ...patch };
    arm({ ...alarm, nextAt: alarm.on ? nextRing(alarm, Date.now()) : null });
    set({ missedAt: null });
  },
  tryOut: () => void ring.start(get().alarm, Date.now(), TRY_RISE_MS),
  snooze: () => ring.snooze(Date.now()),
  stop: () => ring.stop(),
  keepPlaying: () => ring.keepPlaying(Date.now()),
  forgetMissed: () => set({ missedAt: null }),
}));

function arm(alarm: Alarm) {
  useAlarmStore.setState({ alarm });
  keep(KEY, JSON.stringify(alarm));
  tellApp(alarm.nextAt);
}

/** Pages that aren't visible run their timers late, so the app wakes this one on time. */
function tellApp(at: number | null) {
  if (isMainWindow()) void invoke("set_alarm", { at }).catch(() => {});
}

const player = usePlayerStore.getState;
const pauseOrPlay = () => {
  if (player().localActive) void player().togglePlay();
};

let awake = false;
/** A computer that woke up for the alarm would sleep again within minutes, also while it's snoozed. */
function keepAwake(on: boolean) {
  if (on === awake || !isMainWindow()) return;
  awake = on;
  void invoke("keep_awake", { on }).catch(() => {});
}

/** That the queue was replaced, with its Undo. It would cover the buttons while it rings, so it waits. */
let queueMessage: Message | null = null;

const ring = new Ring({
  playing: () => player().localActive && player().isPlaying,
  heard: () => player().localHeard(),
  play: async ({ music, shuffle }) => {
    if (music === "last") {
      if (player().localActive) pauseOrPlay();
      else await player().resumeSavedQueue();
      return;
    }
    await player().playLocalTracks(await alarmSongs(music), { shuffle, startIndex: shuffle ? undefined : 0 });
    const { message, dismiss } = useMessageStore.getState();
    queueMessage = message?.about === QUEUE_MESSAGE ? message : null;
    dismiss(QUEUE_MESSAGE);
  },
  pause: pauseOrPlay,
  resume: (alarm) => {
    if (player().localActive) pauseOrPlay();
    else if (alarm.music === "last") void player().resumeSavedQueue();
  },
  volume: () => player().volumePercent,
  setVolume: (volume) => player().localActive && player().setVolume(volume),
  repeat: () => player().repeat,
  setRepeat: (repeat) => player().setLocalRepeat(repeat),
  setLevel: (level) => player().setLocalRise(level),
  lights: (riseMs) => {
    if (isMainWindow() && (riseMs === null || mayReach("lights"))) void invoke("set_lights_rise", { ms: riseMs }).catch(() => {});
  },
  chime,
  show: () => {
    if (isMainWindow()) void invoke("show_main_window").catch(() => {});
  },
  onChange: (ringing) => {
    keepAwake(ringing.kind !== "off");
    useAlarmStore.setState({ ringing });
    if (ringing.kind !== "off") return;
    if (queueMessage && player().canUndoQueue) useMessageStore.getState().show(queueMessage.text, { about: QUEUE_MESSAGE, undo: queueMessage.undo });
    queueMessage = null;
  },
});

/** Looks at the clock. `now` can be hours after the last look, when the computer slept. */
export function lookAtClock(now: number) {
  ring.tick(now);
  const { alarm } = useAlarmStore.getState();
  if (!alarm.on || alarm.nextAt === null) return;
  const next = nextRing(alarm, now);
  if (now < alarm.nextAt) {
    // The clock was changed, or someone traveled
    if (next !== alarm.nextAt) arm({ ...alarm, nextAt: next });
    return;
  }
  const due = alarm.nextAt;
  const again = alarm.days.length > 0;
  arm({ ...alarm, on: again, nextAt: again ? next : null });
  if (now - due > LATE_MS) useAlarmStore.setState({ missedAt: due });
  else void ring.start(alarm, now);
}

/** Rings again right away, for the dev tools. */
export function endSnooze() {
  if (ring.state.kind === "snoozing") ring.tick(ring.state.until);
}

/** For the window that plays. */
export function startAlarm(): () => void {
  const look = () => lookAtClock(Date.now());
  look();
  const { alarm } = useAlarmStore.getState();
  if (alarm.nextAt !== null) tellApp(alarm.nextAt);
  const timer = window.setInterval(look, TICK_MS);
  const woken = isMainWindow() ? listen("glint-alarm", look) : null;
  return () => {
    window.clearInterval(timer);
    void woken?.then((off) => off()).catch(() => {});
  };
}

/** Looks again at what's saved, after a backup came back. */
export const reloadAlarm = () => useAlarmStore.setState({ alarm: readSaved() });
