import { useEffect, useState } from "react";
import { calendarNow, useCalendarMoves } from "@/lib/clock";
import { dayOf } from "@/lib/history/statsRange";

/** Today as a day number, which moves on at midnight while the page stays open. */
export function useToday(): number {
  const [today, setToday] = useState(() => dayOf(calendarNow()));
  const moved = useCalendarMoves();
  useEffect(() => {
    const now = calendarNow();
    setToday(dayOf(now));
    // Exactly at midnight, for things that wait for it
    const midnight = window.setTimeout(() => setToday(dayOf(calendarNow())), new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime() + 20);
    // Looking often also works after the computer slept or the time zone changed
    const timer = window.setInterval(() => setToday(dayOf(calendarNow())), 30_000);
    return () => {
      window.clearTimeout(midnight);
      window.clearInterval(timer);
    };
  }, [today, moved]);
  return today;
}
