/**
 * The day and hour for greetings, seasons and everything else that asks for the calendar. The dev tools can move it, to
 * see New Year in June. Positions in songs, timers and what's saved in the history use `Date.now()`, which never moves.
 */
import { useSyncExternalStore } from "react";

let shiftMs = 0;
const heard = new Set<() => void>();

export const calendarNow = (): Date => new Date(Date.now() + shiftMs);

/** Something done on a made-up day must not count, such as for a streak. */
export const isCalendarMoved = (): boolean => shiftMs !== 0;

/** From now on it's this moment, and time goes on from there. Null for the real one. */
export function moveCalendar(to: Date | null) {
  shiftMs = to ? to.getTime() - Date.now() : 0;
  heard.forEach((run) => run());
}

const subscribe = (run: () => void) => (heard.add(run), () => void heard.delete(run));
/** Renders again when the calendar was moved. What it returns changes then, for effects that wait for a moment. */
export const useCalendarMoves = (): number => useSyncExternalStore(subscribe, () => shiftMs);
