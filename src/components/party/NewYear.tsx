import { useEffect, useState } from "react";
import { InBackdrop } from "@/components/party/InBackdrop";
import { Met } from "@/components/party/Met";
import { calendarNow, useCalendarMoves } from "@/lib/clock";
import { newYearNow } from "@/lib/party/surprises";

/** For the last seconds of the year, the Ambient player dims and counts down. On TVs too. */
export function NewYear({ open }: { open: boolean }) {
  const [{ show, isYear }, setNow] = useState(() => newYearNow(calendarNow()));
  const moved = useCalendarMoves();
  useEffect(() => {
    if (!open) return;
    let timer = 0;
    const look = () => {
      const now = newYearNow(calendarNow());
      setNow(now);
      // A moment later, since timers can be a little early
      timer = window.setTimeout(look, now.lookAgainMs + 5);
    };
    look();
    return () => window.clearTimeout(timer);
  }, [open, moved]);

  if (!open || show === null) return null;
  return (
    <InBackdrop front>
      <div aria-hidden data-year={isYear} className="party-over party-count">
        <Met id="newyear" />
        <span key={show}>{show}</span>
      </div>
    </InBackdrop>
  );
}
