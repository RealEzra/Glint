import { useEffect, useRef } from "react";
import { pressCut, releaseCut } from "@/lib/effects/cuts";
import { type CutId, CUTS } from "@/lib/local/effects";
import { useEffectsStore } from "@/store/effectsStore";

/** Takes the bass, the voice or the treble out of the song. */
export function CutButtons() {
  return (
    <div role="group" aria-label="Take out" className="fx-holds fx-cuts">
      {CUTS.map(({ id, label, key }) => <CutButton key={id} id={id} label={label} shortcut={key} />)}
    </div>
  );
}

function CutButton({ id, label, shortcut }: { id: CutId; label: string; shortcut: string }) {
  const out = useEffectsStore((s) => s.effects[id]);
  const down = useRef(false);
  const press = () => {
    if (down.current) return;
    down.current = true;
    pressCut(id);
  };
  const letGo = useRef(() => {
    if (!down.current) return;
    down.current = false;
    releaseCut(id);
  }).current;
  useEffect(() => {
    window.addEventListener("blur", letGo);
    return () => {
      window.removeEventListener("blur", letGo);
      letGo();
    };
  }, [letGo]);
  return (
    <button
      type="button"
      aria-pressed={out}
      aria-label={`Take out the ${label.toLowerCase()}`}
      aria-keyshortcuts={shortcut}
      title={`Tap to take it out, or hold. The ${shortcut} key does the same.`}
      className="fx-hold"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        press();
      }}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onLostPointerCapture={letGo}
      onKeyDown={(e) => {
        if (e.key !== " " && e.key !== "Enter") return;
        // Space would play or pause
        e.preventDefault();
        press();
      }}
      onKeyUp={(e) => (e.key === " " || e.key === "Enter") && letGo()}
      onBlur={letGo}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span aria-hidden className="fx-light" />
      <span className="fx-hold-name">{label}</span>
      <kbd aria-hidden>{shortcut}</kbd>
    </button>
  );
}
