import { usePartyStore } from "@/lib/party/partyStore";
import type { Pet } from "@/lib/party/surprises";
import { cn } from "@/lib/utils";

/** Who left prints: whoever was petted last, until Glint closes. */
export const usePrints = (): Pet | null => usePartyStore((s) => s.petted);

/** One step, left and right in turn. */
export function PetPrint({ pet, step, className }: { pet: Pet; step: number; className?: string }) {
  const turn = step % 2 === 0 ? "rotate(-14 12 12)" : "rotate(14 12 12) translate(0 -2.5)";
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={cn("block overflow-visible fill-current", className)}>
      <g transform={turn}>
        {pet === "luna" ? (
          <>
            <path d="M12 12.2c3 0 6.2 3.3 6.2 6.2 0 2-1.5 2.9-3.2 2.7-1.1-.2-2-.5-3-.5s-1.9.3-3 .5c-1.7.2-3.2-.7-3.2-2.7 0-2.9 3.2-6.2 6.2-6.2Z" />
            <ellipse cx="4.2" cy="11.8" rx="2" ry="2.7" transform="rotate(-24 4.2 11.8)" />
            <ellipse cx="9" cy="6.6" rx="2.2" ry="3" transform="rotate(-8 9 6.6)" />
            <ellipse cx="15" cy="6.6" rx="2.2" ry="3" transform="rotate(8 15 6.6)" />
            <ellipse cx="19.8" cy="11.8" rx="2" ry="2.7" transform="rotate(24 19.8 11.8)" />
          </>
        ) : (
          // Hopping bunnies put their long back feet in front
          <>
            <ellipse cx="7.5" cy="8" rx="2.6" ry="6" transform="rotate(-6 7.5 8)" />
            <ellipse cx="16.5" cy="8" rx="2.6" ry="6" transform="rotate(6 16.5 8)" />
            <circle cx="10" cy="20" r="2.1" />
            <circle cx="14.5" cy="21.5" r="2.1" />
          </>
        )}
      </g>
    </svg>
  );
}
