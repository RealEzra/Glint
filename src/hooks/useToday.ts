import { useEffect, useState } from "react";
import { dayOf } from "@/lib/history/statsRange";

/** Today as a day number, which moves on at midnight while the page stays open. */
export function useToday(): number {
  const [today, setToday] = useState(() => dayOf(new Date()));
  useEffect(() => {
    // Looking often also works after the computer slept or the time zone changed
    const timer = window.setInterval(() => setToday(dayOf(new Date())), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return today;
}
