import { type PointerEvent, useEffect, useState } from "react";
import { ShelfPicture } from "@/components/party/ShelfPicture";
import { useHoldsStill } from "@/lib/motion";
import { usePartyStore } from "@/lib/party/partyStore";
import { closeShelf, makeNoise, playShelf } from "@/lib/party/shelfTune";
import { canFind, isShelfFull, shelfOf, type Surprise } from "@/lib/party/shelf";
import { isAndroidRuntime } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";

const isPet = (id: Surprise): id is "luna" | "bunnies" => id === "luna" || id === "bunnies";

export function SurpriseShelf() {
  const seen = usePartyStore((s) => s.found);
  const callPets = usePartyStore((s) => s.callPets);
  // Its own switch knows this one already
  const partyFound = useAppStore((s) => s.partyFound);
  return <Shelf found={partyFound ? [...seen, "party"] : seen} onCall={callPets} />;
}

/** The surprises this person has met, and a hint for each of the others. It isn't there before the first one. */
export function Shelf({ found, onCall }: { found: readonly Surprise[]; onCall: (pet: "luna" | "bunnies") => void }) {
  const [said, setSaid] = useState("");
  const limits = { onPhone: isAndroidRuntime(), still: useHoldsStill() };
  const full = isShelfFull(found, limits);
  useEffect(() => closeShelf, []);
  const shelf = shelfOf(found).filter(({ item, isFound }) => isFound || canFind(item.id, limits));
  if (shelf.length === 0) return null;

  return (
    <div>
      <p id="surprise-shelf" className="text-sm font-medium">What you found</p>
      <ul aria-labelledby="surprise-shelf" className="surprise-shelf">
        {shelf.map(({ item: { id, name, met, hint }, isFound }, place) => {
          if (!isFound) {
            return (
              <li key={id}>
                <ShelfPicture of={null} />
                <span className="text-xs text-muted-foreground"><span className="sr-only">Not found yet. </span>{hint}</span>
              </li>
            );
          }
          const play = (from: HTMLElement) => {
            // Until the shelf is full, everything on it makes the same quiet sound
            if (!full) playShelf([0]);
            else if (id === "luna") makeNoise();
            else playShelf(id === "bunnies" ? [place, place + 2] : [place]);
            if (!limits.still) from.firstElementChild?.animate([{ transform: "none" }, { transform: "translateY(2px) scale(0.97)", offset: 0.2 }, { transform: "none" }], { duration: 320, easing: "ease-out" });
          };
          // A mouse plays as it's pressed, and can slide over the shelf. A finger might only scroll, so it plays when it lets go.
          const byMouse = (e: PointerEvent<HTMLElement>, pressed: boolean) => e.pointerType === "mouse" && pressed && play(e.currentTarget);
          return (
            <li key={id}>
              <button
                type="button"
                onPointerDown={(e) => byMouse(e, e.button === 0)}
                onPointerEnter={(e) => byMouse(e, full && e.buttons === 1)}
                onClick={(e) => {
                  if (e.detail === 0 || (e.nativeEvent as globalThis.PointerEvent).pointerType !== "mouse") play(e.currentTarget);
                  if (!isPet(id)) return;
                  onCall(id);
                  setSaid(id === "luna" ? "Luna sits on the player bar." : "Quinn and Chunky sit on the player bar.");
                }}
              >
                <ShelfPicture of={id} />
                <span className="text-sm font-medium leading-snug">{name}</span>
                <span className={isPet(id) ? "text-xs text-primary" : "text-xs text-muted-foreground"}>{met}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {full && (
        <p className="mt-4 text-sm text-primary">That's all of them. Luna, Quinn and Chunky wear their party hats from now on. And the shelf has learned to play along: try the pictures from left to right.</p>
      )}
      <p role="status" className="sr-only">{said}</p>
    </div>
  );
}
