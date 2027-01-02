import { create } from "zustand";
import { isCalendarMoved } from "@/lib/clock";
import { addTry, type DailyRecord, type DailyTry, readDaily, startDaily } from "@/lib/foryou/daily";
import { keep } from "@/lib/keep";
import type { LocalTrack } from "@/lib/local/types";

const KEY = "glint_daily_v1";

function load(): DailyRecord {
  try {
    return readDaily(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return readDaily(null);
  }
}

interface DailyStore extends DailyRecord {
  begin: (day: number, track: LocalTrack) => void;
  answer: (next: DailyTry) => void;
}

/** Back to what's saved, after a made-up day or when a backup came back. */
export const reloadDaily = () => useDailyStore.setState(load());

/** The song of the day, and how it went so far. */
export const useDailyStore = create<DailyStore>((set, get) => {
  const save = (next: DailyRecord) => {
    const { today, lately, streak, best, wonDay, past } = next;
    set({ today, lately, streak, best, wonDay, past });
    // On a day that the dev tools made up, nothing counts
    if (!isCalendarMoved()) keep(KEY, JSON.stringify({ today, lately, streak, best, wonDay, past }));
  };
  return {
    ...load(),
    begin: (day, track) => save(startDaily(get(), day, track)),
    answer: (next) => save(addTry(get(), next)),
  };
});
