import { create } from "zustand";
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

/** The song of the day, and how it went so far. */
export const useDailyStore = create<DailyStore>((set, get) => {
  const save = (next: DailyRecord) => {
    const { today, streak, best, wonDay, past } = next;
    set({ today, streak, best, wonDay, past });
    keep(KEY, JSON.stringify({ today, streak, best, wonDay, past }));
  };
  return {
    ...load(),
    begin: (day, track) => save(startDaily(get(), day, track)),
    answer: (next) => save(addTry(get(), next)),
  };
});
