import { dismissMilestone, summonMilestone } from "@/components/party/MilestoneCard";
import { say } from "@/dev/sims/show";
import { ensureSong } from "@/dev/sims/song";
import type { Sim } from "@/dev/sims/types";
import { beginSimulation, endSimulation } from "@/lib/dev/simulating";
import type { WakeInfo } from "@/lib/alarm/wake";
import { setRule } from "@/lib/dev/rules";
import { MILESTONES } from "@/lib/party/surprises";
import { endSnooze, useAlarmStore } from "@/store/alarmStore";
import { useAppStore } from "@/store/appStore";
import { useExtrasStore } from "@/store/extrasStore";
import { useLibraryStore } from "@/store/libraryStore";
import { useServerStore } from "@/store/serverStore";
import { useWindowStore } from "@/store/windowStore";

const ALARM = "alarm";

/** It rings with real music, which nobody chose to hear, so it counts as made up. */
function ring() {
  const { ringing, tryOut } = useAlarmStore.getState();
  if (ringing.kind !== "off") return;
  const stop = useAlarmStore.subscribe((s) => s.ringing.kind === "off" && endSimulation(ALARM));
  beginSimulation({
    id: ALARM, name: "Alarm", music: true,
    stop: () => {
      stop();
      useAlarmStore.getState().stop();
    },
  });
  tryOut();
}

/** The alarm's own window only has something to say when there's something to play. */
function needSongs() {
  if (useLibraryStore.getState().tracks.length === 0 && !useServerStore.getState().server) throw new Error("The alarm needs songs. Add some to the library first, or make them up under Data.");
}

function missed() {
  needSongs();
  beginSimulation({ id: "missed", name: "A missed alarm", stop: () => useAlarmStore.getState().forgetMissed() });
  useAlarmStore.setState({ missedAt: Date.now() - 3 * 3_600_000 });
  useWindowStore.getState().ask("alarm");
}

const WAKES: { id: string; name: string; info: WakeInfo }[] = [
  { id: "yes", name: "It may", info: { pluggedIn: true, onBattery: null } },
  { id: "battery", name: "Not on battery", info: { pluggedIn: true, onBattery: false } },
  { id: "no", name: "It may not", info: { pluggedIn: false, onBattery: false } },
  { id: "never", name: "No such thing here", info: { pluggedIn: null, onBattery: null } },
];

function wakes(id: string) {
  needSongs();
  const { info } = WAKES.find((w) => w.id === id) ?? WAKES[0];
  beginSimulation({ id: "wakes", name: "Waking the computer", stop: () => setRule("wakes", null) });
  setRule("wakes", /^(get_wake_info|open_wake_settings)$/, { answer: (_, command) => (command === "get_wake_info" ? info : null) });
  useWindowStore.getState().ask("alarm");
}

const group = "Milestones and alarms" as const;
export const MILESTONE_SIMS: Sim[] = [
  {
    id: "milestone", group, name: "A round number of songs", choices: MILESTONES.map((mark) => ({ id: String(mark), name: mark.toLocaleString() })),
    run: (mark) => {
      useAppStore.getState().setAmbientOpen(false);
      beginSimulation({ id: "milestone", name: `Song ${Number(mark).toLocaleString()}`, stop: dismissMilestone });
      if (summonMilestone(Number(mark), () => endSimulation("milestone"))) return;
      endSimulation("milestone");
      throw new Error("The card has no place on the page that's open now.");
    },
  },
  { id: "alarm-rings", group, name: "Alarm rings", about: "Gets loud within seconds.", run: ring },
  { id: "alarm-snooze", group, name: "Alarm is snoozed", run: () => { ring(); useAlarmStore.getState().snooze(); } },
  {
    id: "alarm-again", group, name: "Snooze is over",
    run: () => {
      if (useAlarmStore.getState().ringing.kind === "off") ring();
      if (useAlarmStore.getState().ringing.kind === "ringing") useAlarmStore.getState().snooze();
      endSnooze();
    },
  },
  { id: "alarm-missed", group, name: "Alarm was missed", about: "The computer slept. The alarm's window says so.", run: missed },
  { id: "alarm-wakes", group, name: "Alarm may wake the computer", about: "What the alarm's window says about it.", choices: WAKES, run: wakes },
  {
    id: "sleep-ends", group, name: "Sleep timer ends in 10 seconds", about: "The music fades and pauses.",
    run: () => {
      ensureSong();
      useExtrasStore.setState({ sleepEndsAt: Date.now() + 10_000, sleepEndOfTrack: false });
      say("The music fades out and pauses in 10 seconds.");
    },
  },
  {
    id: "focus-ends", group, name: "Focus timer ends in 5 seconds",
    run: () => {
      const { pomodoroMode, pomodoroDurationSec } = useExtrasStore.getState();
      useExtrasStore.setState({ pomodoroRunning: true, pomodoroRemainingSec: 5, pomodoroMode, pomodoroDurationSec });
    },
  },
];
