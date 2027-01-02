import { type KeyboardEvent, useEffect, useRef } from "react";
import { ChevronsUp, DoorClosed, Repeat2, type LucideIcon, Rewind, TrendingDown, Undo2, Waves } from "lucide-react";
import { useBuilds } from "@/components/effects/LookAhead";
import { useBuildPhase } from "@/hooks/useBuildPhase";
import { HOLD_EFFECTS, type HoldEffect } from "@/lib/local/effects";
import { useEffectsStore } from "@/store/effectsStore";
import { usePlayerStore } from "@/store/playerStore";

const ICONS: Record<Exclude<HoldEffect, "loop">, LucideIcon> = {
  underwater: Waves, "next-room": DoorClosed, "echo-out": Undo2, stutter: Repeat2, "tape-stop": TrendingDown, "build-up": ChevronsUp, rewind: Rewind,
};

export function HoldButtons({ visible }: { visible: boolean }) {
  const song = usePlayerStore((s) => s.track?.id);
  useEffect(() => {
    if (!visible || !song) return;
    const { readAhead } = usePlayerStore.getState();
    readAhead(true);
    return () => readAhead(false);
  }, [visible, song]);
  return (
    <div role="group" aria-label="Effects while you hold" className="fx-holds">
      {HOLD_EFFECTS.map(({ id, label }, i) => <HoldButton key={id} id={id} label={label} number={i + 1} />)}
    </div>
  );
}

function HoldButton({ id, label, number }: { id: keyof typeof ICONS; label: string; number: number }) {
  const held = useEffectsStore((s) => s.held === id);
  const aimed = useBuilds((b) => id === "build-up" && b?.aimed === true);
  const on = held || aimed;
  const down = useRef(false);
  const press = () => {
    if (down.current) return;
    down.current = true;
    useEffectsStore.getState().press(id);
  };
  const letGo = useRef(() => {
    if (!down.current) return;
    down.current = false;
    useEffectsStore.getState().release(id);
  }).current;
  useEffect(() => {
    window.addEventListener("blur", letGo);
    return () => {
      window.removeEventListener("blur", letGo);
      letGo();
    };
  }, [letGo]);

  const onKey = (e: KeyboardEvent, then: () => void) => {
    if (e.key !== " " && e.key !== "Enter") return;
    // Space would play or pause
    e.preventDefault();
    then();
  };
  const Icon = ICONS[id];
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-keyshortcuts={String(number)}
      title={id === "build-up" ? `Tap, and it lands on the next drop. Or hold, and let go for the drop. ${number} on your keyboard does the same.` : `Hold for ${label.toLowerCase()}. You can also hold ${number} on your keyboard.`}
      className="fx-hold"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        press();
      }}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onLostPointerCapture={letGo}
      onKeyDown={(e) => onKey(e, press)}
      onKeyUp={(e) => onKey(e, letGo)}
      onBlur={letGo}
      onContextMenu={(e) => e.preventDefault()}
    >
      {id === "build-up" && <BuildFill />}
      <span aria-hidden className="fx-light" />
      <Icon aria-hidden />
      <span className="fx-hold-name">{label}</span>
      <kbd aria-hidden>{number}</kbd>
    </button>
  );
}

/** Fills the button while the tension rises, and lights up for the drop. */
function BuildFill() {
  const ref = useBuildPhase<HTMLSpanElement>();
  return <span ref={ref} aria-hidden className="fx-build" />;
}
