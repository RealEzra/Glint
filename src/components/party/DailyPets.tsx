import { useEffect, useState } from "react";
import { BunniesLying, BunniesSitting } from "@/components/party/Bunnies";
import { LunaSitting, LunaSleeping } from "@/components/party/Luna";
import { useMet } from "@/components/party/Met";
import { dailyGuests } from "@/lib/foryou/daily";
import { usePartyStore } from "@/lib/party/partyStore";
import { useSummon } from "@/lib/party/summon";
import { useAppStore } from "@/store/appStore";

const AWAKE_MS = 2600;
/** The dev tools show all of them. */
const ALL = 30;

/** After a week of solved songs, Luna sleeps on the card of the day, and after a month Quinn and Chunky lie there too. */
export function DailyPets({ streak, solved }: { streak: number; solved: boolean }) {
  const on = useAppStore((s) => s.surprises);
  const [summoned, setSummoned] = useState(false);
  useSummon("streak", () => setSummoned((on) => !on));
  const guests = on ? dailyGuests(summoned ? ALL : solved ? streak : 0) : [];
  const [awake, setAwake] = useState<"luna" | "bunnies" | null>(null);
  useMet("streak", guests.length > 0);
  useEffect(() => {
    if (!awake) return;
    const timer = window.setTimeout(() => setAwake(null), AWAKE_MS);
    return () => window.clearTimeout(timer);
  }, [awake]);
  if (guests.length === 0) return null;
  const pet = (who: "luna" | "bunnies") => {
    setAwake(who);
    usePartyStore.getState().setPetted(who);
  };
  return (
    <div className="fy-guests">
      {guests.includes("bunnies") && <button type="button" aria-label="Pet Quinn and Chunky" onClick={() => pet("bunnies")}>{awake === "bunnies" ? <BunniesSitting /> : <BunniesLying />}</button>}
      <button type="button" aria-label="Pet Luna" onClick={() => pet("luna")}>{awake === "luna" ? <LunaSitting /> : <LunaSleeping />}</button>
    </div>
  );
}
