import { useEffect } from "react";
import { useReducedMotion } from "@/lib/motion";
import { type ShownReaction, useJamStore } from "@/store/jamStore";

const LISTED_MS = 4000;

/** Without motion: who sent what, for a few seconds. */
function ListedReaction({ id, name, reaction }: ShownReaction) {
  const drop = useJamStore((s) => s.dropReaction);
  useEffect(() => {
    const timer = window.setTimeout(() => drop(id), LISTED_MS);
    return () => window.clearTimeout(timer);
  }, [id, drop]);
  return <li className="solid-panel rounded-full px-3 py-1 text-xs shadow-lg">{reaction} {name}</li>;
}

/** What friends send floats up over every page and the Ambient player. */
export function JamReactions() {
  const reactions = useJamStore((s) => s.reactions);
  const drop = useJamStore((s) => s.dropReaction);
  // The calm preset gets the list too
  const still = useReducedMotion() || document.documentElement.dataset.motion === "minimal";
  if (reactions.length === 0) return null;
  if (still) {
    return (
      <ul aria-hidden className="jam-listed pointer-events-none fixed z-[60] flex flex-col items-end gap-1.5">
        {reactions.slice(-4).map((r) => <ListedReaction key={r.id} {...r} />)}
      </ul>
    );
  }
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[60] overflow-hidden">
      {reactions.map(({ id, name, reaction }) => (
        <div
          key={id}
          className="jam-float"
          // Spread out by their number, so two in a row don't lie on each other
          style={{ right: `${6 + ((id * 37) % 30)}%`, "--sway": `${((id * 53) % 60) - 30}px` } as React.CSSProperties}
          onAnimationEnd={(e) => e.target === e.currentTarget && drop(id)}
        >
          <span className="text-4xl leading-none">{reaction}</span>
          <span className="solid-panel max-w-32 truncate rounded-full px-2 py-0.5 text-xs">{name}</span>
        </div>
      ))}
    </div>
  );
}
