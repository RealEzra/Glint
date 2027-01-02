import { useEffect } from "react";
import { useHoldsStill } from "@/lib/motion";
import { usePartyStore } from "@/lib/party/partyStore";
import { isShelfFull } from "@/lib/party/shelf";
import type { Pet } from "@/lib/party/surprises";
import { isAndroidRuntime } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { useMessageStore } from "@/store/messageStore";

const CELEBRATED_KEY = "glint_full_shelf_v1";

/** Whether every surprise was found. Party mode is written down somewhere else. */
export function useShelfFull(): boolean {
  const found = usePartyStore((s) => s.found);
  const party = useAppStore((s) => s.partyFound);
  const still = useHoldsStill();
  return isShelfFull(party ? [...found, "party"] : found, { onPhone: isAndroidRuntime(), still });
}

/** Everyone comes at once when the last surprise was found. */
export function FullShelf() {
  const full = useShelfFull();
  useEffect(() => {
    if (!full) return;
    try {
      if (localStorage.getItem(CELEBRATED_KEY)) return;
      localStorage.setItem(CELEBRATED_KEY, "1");
    } catch {
      return;
    }
    usePartyStore.getState().callPets("everyone");
    useMessageStore.getState().show("You found every surprise. Everyone came to celebrate.");
  }, [full]);
  return null;
}

/** What they wear from then on. Places are in the pets' own pictures, see Luna.tsx and Bunnies.tsx. */
export function PartyHats({ pet }: { pet: Pet }) {
  return (
    <span aria-hidden className="party-hats">
      {(pet === "luna" ? ["luna"] : ["chunky", "quinn"]).map((who) => <i key={who} data-who={who} />)}
    </span>
  );
}
