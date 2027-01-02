import { useEffect, useState } from "react";
import { LunaSitting, LunaSleeping } from "@/components/party/Luna";
import { useMet } from "@/components/party/Met";
import { usePartyStore } from "@/lib/party/partyStore";

const AWAKE_MS = 2600;

/** While the Ambient player hides the bar that Luna sits on, she rides the record. Petting her makes her bat at the arm. */
export function RecordRider({ onBat }: { onBat: () => void }) {
  const here = usePartyStore((s) => s.pets.includes("luna"));
  return here ? <Rider onBat={onBat} /> : null;
}

function Rider({ onBat }: { onBat: () => void }) {
  useMet("rider");
  const [awake, setAwake] = useState(false);
  const disco = usePartyStore((s) => s.disco);
  useEffect(() => {
    if (!awake) return;
    const timer = window.setTimeout(() => setAwake(false), AWAKE_MS);
    return () => window.clearTimeout(timer);
  }, [awake]);
  return (
    <button
      type="button"
      aria-label="Pet Luna"
      className="party-rider"
      // Or it would grab the record
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => {
        if (awake) return;
        setAwake(true);
        usePartyStore.getState().setPetted("luna");
        onBat();
      }}
    >
      {awake ? <LunaSitting /> : <LunaSleeping oneEye={disco} />}
    </button>
  );
}
