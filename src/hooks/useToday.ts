import { useEffect, useState } from "react";
import { dayOf } from "@/lib/history/statsRange";

/** Today as a day number, which moves on at midnight while the page stays open. */
export function useToday(): number {
  const [today, setToday] = useState(() => dayOf(new Date()));
  useEffect(() => {
    // Exactly at midnight, for things that wait for it
    const now = new Date();
    const midnight = window.setTimeout(() => setToday(dayOf(new Date())), new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime() + 20);
    // Looking often also works after the computer slept or the time zone changed
    const timer = window.setInterval(() => setToday(dayOf(new Date())), 30_000);
    return () => {
      window.clearTimeout(midnight);
      window.clearInterval(timer);
    };
  }, [today]);
  return today;
}
