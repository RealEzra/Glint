/** What a person reached or set up and that no other part of a backup holds: best results, streaks, found surprises, the alarm. */
import { type Alarm, readAlarm } from "@/lib/alarm/alarm";
import { type MidiMap, readMidiMap } from "@/lib/effects/midi";
import { type DailyRecord, mergeDaily, readDaily } from "@/lib/foryou/daily";
import { mergeQuizBests, type QuizBests, readQuizBests } from "@/lib/foryou/quizBests";
import { mergeMissed, type Missed, readMissed } from "@/lib/foryou/quizMissed";
import { keep } from "@/lib/keep";
import { type DeviceEqualizer, readEqualizers } from "@/lib/local/savedOutputs";
import { mergeBests, readBests, type TypeBests } from "@/lib/lyrics/typeAlong";
import { readFound, type Surprise } from "@/lib/party/shelf";
import { readReached } from "@/lib/party/surprises";
import { LOOP_BOOK_KEY, type LoopSet, mergeLoops, readLoopBook } from "@/lib/studio/loopBook";
import { readStudio, type StudioSettings } from "@/lib/studio/tools";

export interface OwnData {
  /** Best results of Type along, by song. */
  typing: TypeBests;
  /** The same for Catch the word. */
  caught: TypeBests;
  quiz: QuizBests;
  /** Songs to ask again. */
  missed: Missed[];
  /** The song of the day and its streak. */
  daily: DailyRecord;
  /** With "party" when Party mode was found. */
  found: Surprise[];
  /** The last milestone that was celebrated. */
  reached: number;
  /** Null when none was ever set. */
  alarm: Alarm | null;
  loops: LoopSet[];
  // These belong to the settings, so they only come back with those
  studio: StudioSettings | null;
  midi: MidiMap;
  equalizers: Record<string, DeviceEqualizer>;
  ignoredApps: string[];
}

/** Checks what a backup says, with what each part uses for its own saved data. */
export function readOwnData(saved: unknown): OwnData {
  const from = (typeof saved === "object" && saved && !Array.isArray(saved) ? saved : {}) as Partial<Record<keyof OwnData, unknown>>;
  const alarm = typeof from.alarm === "object" && from.alarm ? readAlarm(from.alarm) : null;
  return {
    typing: readBests(from.typing),
    caught: readBests(from.caught),
    quiz: readQuizBests(from.quiz),
    missed: readMissed(from.missed),
    daily: readDaily(from.daily),
    found: readFound(JSON.stringify(from.found ?? []), 0),
    reached: readReached(String(from.reached ?? "")),
    // It would be a rude surprise if an old backup started to ring
    alarm: alarm && { ...alarm, on: false, nextAt: null },
    loops: readLoopBook(from.loops),
    studio: typeof from.studio === "object" && from.studio ? readStudio(JSON.stringify(from.studio)) : null,
    midi: readMidiMap(from.midi),
    equalizers: readEqualizers(from.equalizers),
    ignoredApps: Array.isArray(from.ignoredApps) ? from.ignoredApps.filter((app): app is string => typeof app === "string" && app !== "") : [],
  };
}

const KEYS = { typing: "glint_typing_v1", caught: "glint_catch_v1", quiz: "glint_foryou_v1", daily: "glint_daily_v1", alarm: "glint_alarm_v1", studio: "glint_studio_v1", midi: "glint_midi_v1", outputs: "glint_outputs_v1", ignored: "glint_ignored_apps_v1", loops: LOOP_BOOK_KEY } as const;

function saved(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}
const part = (key: string, name: string) => (saved(key) as Record<string, unknown> | null)?.[name];

/** What's saved on this device. Not what the stores show, since the dev tools can make up a day or its surprises. */
export const collectOwnData = ({ found, reached }: Pick<OwnData, "found" | "reached">): OwnData => ({
  ...readOwnData({
    typing: saved(KEYS.typing), caught: saved(KEYS.caught), quiz: part(KEYS.quiz, "best"), missed: part(KEYS.quiz, "missed"), daily: saved(KEYS.daily), alarm: saved(KEYS.alarm), studio: saved(KEYS.studio),
    midi: part(KEYS.midi, "map"), equalizers: part(KEYS.outputs, "equalizers"), ignoredApps: saved(KEYS.ignored), loops: saved(KEYS.loops),
  }),
  found,
  reached,
});

/** Keeps the better one of each result. Whoever shows them has to look again. */
export function restoreResults({ typing, caught, quiz, missed, daily, alarm, loops }: OwnData) {
  if (Object.keys(typing).length > 0) keep(KEYS.typing, JSON.stringify(mergeBests(readBests(saved(KEYS.typing)), typing)));
  if (Object.keys(caught).length > 0) keep(KEYS.caught, JSON.stringify(mergeBests(readBests(saved(KEYS.caught)), caught)));
  if (Object.keys(quiz).length + missed.length > 0) {
    const ours = saved(KEYS.quiz);
    keep(KEYS.quiz, JSON.stringify({ ...(ours as object | null), best: mergeQuizBests(readQuizBests(part(KEYS.quiz, "best")), quiz), missed: mergeMissed(readMissed(part(KEYS.quiz, "missed")), missed) }));
  }
  keep(KEYS.daily, JSON.stringify(mergeDaily(readDaily(saved(KEYS.daily)), daily)));
  if (loops.length > 0) keep(KEYS.loops, JSON.stringify(mergeLoops(readLoopBook(saved(KEYS.loops)), loops)));
  // One that was set here stays
  if (alarm && saved(KEYS.alarm) === null) keep(KEYS.alarm, JSON.stringify(alarm));
}
