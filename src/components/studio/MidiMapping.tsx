import { useEffect } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import type { KnobLearn } from "@/components/studio/Knob";
import { type MappedPart, useKeysMidiStore } from "@/components/studio/useKeysMidi";
import { midiLabel, type MidiTarget, targetName } from "@/lib/effects/midi";
import { hasMidi, useMidiStore } from "@/lib/effects/midiController";

/** Something that a control on the hardware can do, and what it's called here. */
export type MidiPlace = [target: MidiTarget, label: string];

/** What moves a control now, for the knob on the screen that stands for it. */
export function useLearn(part: MappedPart) {
  const { learning, map, learn } = useMidiStore();
  const mapping = useKeysMidiStore((s) => s.mapping === part);
  return (target: MidiTarget): KnobLearn | undefined => {
    if (!mapping) return undefined;
    const source = map[target];
    const waiting = learning === target;
    return { waiting, shown: waiting ? "Move it" : source ? midiLabel(source) : "Not set", onPick: () => learn(waiting ? null : target) };
  };
}

/** Starts giving out the controls of a controller. */
export function MapButton({ part, title }: { part: MappedPart; title: string }) {
  const { status, names, connect } = useMidiStore();
  const mapping = useKeysMidiStore((s) => s.mapping === part);
  const setMapping = useKeysMidiStore((s) => s.setMapping);
  if (!hasMidi() && status !== "on") return null;
  const press = async () => {
    if (mapping) return setMapping(null);
    if (status !== "on") await connect();
    if (useMidiStore.getState().status === "on") setMapping(part);
  };
  return (
    <button type="button" className="studio-key" aria-pressed={mapping} disabled={status === "asking"} title={title} onClick={() => void press()}>
      <SlidersHorizontal aria-hidden /> {mapping ? "Done" : status === "on" && names.length === 0 ? "Map MIDI (no controller)" : "Map MIDI"}
    </button>
  );
}

/** What a controller can do here besides knobs on the screen, and how to forget one. */
export function Mapping({ part, places, hint }: { part: MappedPart; places: MidiPlace[]; hint: string }) {
  const mapping = useKeysMidiStore((s) => s.mapping === part);
  const { learning, map, forget } = useMidiStore();
  const learn = useLearn(part);
  useEffect(() => {
    if (!mapping) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (useMidiStore.getState().learning) useMidiStore.getState().learn(null);
      else useKeysMidiStore.getState().setMapping(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      // This is closed while it still waits
      if (useKeysMidiStore.getState().mapping === part) useKeysMidiStore.getState().setMapping(null);
    };
  }, [mapping, part]);
  if (!mapping) return null;
  const waits = learning && targetName(learning);
  return (
    <div className="studio-own-map">
      <p role="status" className="text-xs">
        {waits ? `${learning.startsWith("press-") ? "Press a pad or key" : "Turn a knob or move a fader"} on your controller for ${waits}.` : hint}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {places.map(([target, label]) => {
          const { waiting, shown, onPick } = learn(target)!;
          return <button key={target} type="button" className="studio-key" aria-pressed={waiting} onClick={onPick}>{label}: {shown}</button>;
        })}
        {learning && map[learning] && <button type="button" className="studio-key" onClick={() => { forget(learning); useMidiStore.getState().learn(null); }}><X aria-hidden /> Forget {targetName(learning)}</button>}
      </div>
    </div>
  );
}
