import { SliderRow, SwitchRow } from "@/components/settings/controls";
import { setQuieterVocals } from "@/lib/effects/karaoke";
import { MIN_KARAOKE, useEffectPrefs } from "@/lib/effects/prefs";
import { useEffectsStore } from "@/store/effectsStore";

/** Turns the singer down. Only render this while the effects can be heard, see `useEffectsWork`. */
export function QuieterVocals() {
  const amount = useEffectsStore((s) => s.effects.lessVocals);
  const set = useEffectPrefs((s) => s.set);
  const change = (karaoke: number) => {
    set({ karaoke });
    useEffectsStore.getState().setEffects({ lessVocals: karaoke });
  };
  return (
    <div className="space-y-2.5">
      <SwitchRow
        label="Quieter vocals"
        desc="Turns down what's in the middle, which is usually the singer. It works best with studio recordings. Some voices only get a little quieter, and drums can too."
        checked={amount > 0}
        onChange={setQuieterVocals}
      />
      {amount > 0 && <SliderRow label="How much" value={amount} shown={`${Math.round(amount * 100)}%`} min={MIN_KARAOKE} max={1} step={0.05} onChange={change} />}
    </div>
  );
}
