import { useEffect, useRef, useState } from "react";
import { useMet } from "@/components/party/Met";
import { useToday } from "@/hooks/useToday";
import { calendarNow } from "@/lib/clock";
import { simulations } from "@/lib/dev/simulating";
import { birthdayText, yearsToday } from "@/lib/party/eggs";
import { useSummon } from "@/lib/party/summon";
import { usePartyStore } from "@/lib/party/partyStore";
import { isAndroidRuntime, isDemoMode, isMainWindow } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { useExtrasStore } from "@/store/extrasStore";
import { usePlayerStore } from "@/store/playerStore";

/** The year in which the candle was blown out last. */
const BLOWN_KEY = "glint_candle_v1";
const SMOKE_MS = 2600;
/** A mouse that only passes slowly doesn't make any wind. */
const WIND_PX = 9;

function wasBlown(year: number): boolean {
  try {
    return localStorage.getItem(BLOWN_KEY) === String(year);
  } catch {
    return false;
  }
}

/** A candle on the cover, on the day someone began with Glint. Wipe over the flame to blow it out. */
export function Candle() {
  const on = useAppStore((s) => s.surprises);
  const loaded = useExtrasStore((s) => s.historyLoaded);
  useToday();
  // Only the day of the first play matters, and that doesn't change while this is open
  const [years, setYears] = useState(0);
  const today = calendarNow().toDateString();
  useEffect(() => {
    const now = calendarNow();
    const mine = isMainWindow() || isAndroidRuntime() || isDemoMode();
    setYears(on && mine && loaded && !wasBlown(now.getFullYear()) ? yearsToday(useExtrasStore.getState().listeningHistory, now) : 0);
  }, [on, loaded, today]);
  useSummon("birthday", () => setYears(3));
  return years > 0 ? <Flame years={years} onGone={() => setYears(0)} /> : null;
}

function Flame({ years, onGone }: { years: number; onGone: () => void }) {
  useMet("birthday");
  const [out, setOut] = useState(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!out) return;
    const timer = window.setTimeout(onGone, SMOKE_MS);
    return () => window.clearTimeout(timer);
  }, [out, onGone]);
  const blow = () => {
    if (out) return;
    setOut(true);
    try {
      // One that the dev tools lit doesn't count
      if (simulations().length === 0) localStorage.setItem(BLOWN_KEY, String(calendarNow().getFullYear()));
    } catch {
      // Then it burns again next time
    }
    const song = usePlayerStore.getState().track?.id;
    if (song) usePartyStore.getState().setNote({ song, text: birthdayText(years) });
  };
  return (
    <button
      type="button"
      aria-label="Blow out the candle"
      className="party-candle"
      data-out={out}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => {
        const before = last.current;
        last.current = { x: e.clientX, y: e.clientY };
        if (before && Math.hypot(e.clientX - before.x, e.clientY - before.y) > WIND_PX) blow();
      }}
      onPointerLeave={() => (last.current = null)}
      onClick={blow}
    >
      <svg viewBox="0 0 40 80" aria-hidden>
        <path className="candle-smoke" d="M20 30q-6-8 0-14t0-14" />
        <path className="candle-flame" d="M20 6c6 8 8 12 8 16a8 8 0 0 1-16 0c0-4 2-8 8-16Z" />
        <path className="candle-heart" d="M20 16c3 4 4 6 4 8a4 4 0 0 1-8 0c0-2 1-4 4-8Z" />
        <path d="M20 29v6" stroke="#2b211a" strokeWidth="1.6" strokeLinecap="round" />
        <rect x="14" y="35" width="12" height="43" rx="2.5" fill="#f4ead8" />
        <path d="M14 44l12-5v6l-12 5zM14 57l12-5v6l-12 5zM14 70l12-5v6l-12 5z" fill="var(--primary)" />
      </svg>
    </button>
  );
}
