import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { Infinity as Endless } from "lucide-react";
import { ARP_ORDERS, ARP_STEPS, arpNotes } from "@/lib/studio/arpeggio";
import type { Voice } from "@/lib/studio/instrument";
import { nameKey, type MusicKey } from "@/lib/studio/musicKey";
import { useStudioStore } from "@/lib/studio/studioStore";
import { usePlayerStore } from "@/store/playerStore";

const LIT_MS = 110;
const along = () => usePlayerStore.getState().along();

interface Playing {
  key: MusicKey | null;
  cents: number;
  keysVoice: Voice;
}

/**
 * Plays held keys one after another. `hold` gets all keys that are down, each time that changes, and says whether it
 * plays them. With `stays`, the last ones go on after they're let go, until others are pressed.
 */
export function useArpeggio(now: RefObject<Playing>, piano: RefObject<HTMLElement | null>) {
  const { keysArp, keysArpBeats, keysVoice } = useStudioStore();
  const [stays, setStays] = useState(false);
  // So the keys that are down aren't let go when it changes
  const keeps = useRef(stays);
  keeps.current = stays;
  const held = useRef<number[]>([]);
  const fingers = useRef(0);
  const strength = useRef(0.8);

  const start = useCallback(() => {
    const { keysArp, keysArpBeats } = useStudioStore.getState();
    const { key, cents, keysVoice } = now.current;
    along()?.setArpeggio(keysArp && held.current.length > 0 ? { notes: arpNotes(held.current, key), order: keysArp, beats: keysArpBeats, voice: keysVoice, cents, strength: strength.current } : null);
  }, [now]);
  const hold = useCallback((notes: number[], how?: number): boolean => {
    if (!useStudioStore.getState().keysArp) return false;
    if (how !== undefined) strength.current = how;
    const before = fingers.current;
    fingers.current = notes.length;
    // Letting one go of several is no new chord yet
    if (keeps.current && notes.length < before) return true;
    held.current = notes;
    start();
    return true;
  }, [start]);

  // Another order, speed or sound goes on with the same keys
  useEffect(start, [start, keysArp, keysArpBeats, keysVoice]);
  // So does a song in another key
  const name = now.current.key && nameKey(now.current.key);
  useEffect(start, [start, name]);

  useEffect(() => {
    const player = along();
    if (!player) return;
    player.onStep = (note) => {
      const key = piano.current?.querySelector<HTMLElement>(`[data-note="${note - useStudioStore.getState().keysTranspose}"]`);
      if (!key) return;
      key.dataset.step = "";
      window.setTimeout(() => delete key.dataset.step, LIT_MS);
    };
  }, [piano]);

  const end = useCallback(() => {
    held.current = [];
    along()?.setArpeggio(null);
  }, []);
  return {
    hold, end, stays,
    setStays: (on: boolean) => {
      setStays(on);
      if (!on && fingers.current === 0) end();
    },
  };
}

/** How held keys are played. */
export function ArpeggioRow({ stays, onStays, onEnd }: { stays: boolean; onStays: (on: boolean) => void; onEnd: () => void }) {
  const { keysArp, keysArpBeats, change } = useStudioStore();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span aria-hidden className="studio-engraved">Arpeggio</span>
      <div role="group" aria-label="Arpeggio, held keys one after another" className="flex flex-wrap gap-1.5">
        {ARP_ORDERS.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            className="studio-key"
            aria-pressed={keysArp === id}
            title="Hold a key and it plays a chord that fits the song, note by note. Hold several to play those."
            onClick={() => {
              if (keysArp === id) onEnd();
              change({ keysArp: keysArp === id ? null : id });
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {keysArp && (
        <>
          <div role="group" aria-label="Length of each note" className="flex gap-1.5">
            {ARP_STEPS.map(({ beats, name }) => <button key={beats} type="button" className="studio-key tabular-nums" aria-pressed={keysArpBeats === beats} onClick={() => change({ keysArpBeats: beats })}>{name}</button>)}
          </div>
          <button type="button" className="studio-key" aria-pressed={stays} title="Goes on after you let go, until you press other keys" onClick={() => onStays(!stays)}><Endless aria-hidden /> Keep going</button>
        </>
      )}
    </div>
  );
}
