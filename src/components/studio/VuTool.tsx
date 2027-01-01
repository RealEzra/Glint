import { useEffect, useRef } from "react";
import { Dial, setNeedle } from "@/components/studio/Dial";
import { useFrames } from "@/components/studio/Screen";
import { Segmented } from "@/components/settings/controls";
import { countTap } from "@/lib/party/keys";
import { useReducedMotion } from "@/lib/motion";
import { Knock, VuNeedle } from "@/lib/studio/dsp";
import { wakeStudio } from "@/lib/studio/frames";
import { subscribeSamples } from "@/lib/studio/sound";
import { useStudioStore } from "@/lib/studio/studioStore";
import { VU_REFERENCES } from "@/lib/studio/tools";
import { useAppStore } from "@/store/appStore";

/** Just below the loudest a file can hold, in amplitude (-1 dBFS). */
const PEAK = 10 ** (-1 / 20);
const PEAK_HOLD_MS = 900;
/** This many quick taps on the glass turn the tubes on or off. */
const TUBE_TAPS = 5;

export function VuTool() {
  const reference = useStudioStore((s) => s.vuReference);
  const box = useRef<HTMLDivElement>(null);
  const needles = [useRef<SVGGElement>(null), useRef<SVGGElement>(null)];
  const lamps = [useRef<SVGGElement>(null), useRef<SVGGElement>(null)];
  const meters = useRef([new VuNeedle(), new VuNeedle()]);
  const peakAt = useRef([-Infinity, -Infinity]);
  const knocks = useRef([new Knock(), new Knock()]);
  const taps = useRef({ count: 0, at: -Infinity });
  const calm = useReducedMotion();

  const tap = (side: number) => {
    if (!useAppStore.getState().surprises) return;
    if (!calm) knocks.current[side].hit();
    taps.current = countTap(taps.current, performance.now());
    if (taps.current.count === TUBE_TAPS) {
      taps.current.count = 0;
      const { tubes, change } = useStudioStore.getState();
      change({ tubes: !tubes });
    }
    // Also while nothing plays
    wakeStudio();
  };

  useEffect(() => subscribeSamples((left, right, rate) => {
    [left, right].forEach((side, i) => {
      meters.current[i].add(side, rate);
      if (side.some((s) => s > PEAK || s < -PEAK)) peakAt.current[i] = performance.now();
    });
  }), []);

  useFrames(box, (now, seconds) => {
    const zero = 10 ** ((reference + 3) / 20);
    for (const i of [0, 1]) {
      setNeedle(needles[i].current, meters.current[i].level / zero + knocks.current[i].next(seconds));
      if (lamps[i].current) lamps[i].current!.style.opacity = now - peakAt.current[i] < PEAK_HOLD_MS ? "1" : "0";
    }
    return knocks.current.some((k) => k.moving);
  });

  return (
    <div className="flex h-full flex-col justify-between gap-3">
      <div ref={box} className="grid flex-1 grid-cols-2 content-center gap-3">
        <Dial label="VU meter, left" name="VU  L" needle={needles[0]} lamp={lamps[0]} onTap={() => tap(0)} />
        <Dial label="VU meter, right" name="VU  R" needle={needles[1]} lamp={lamps[1]} onTap={() => tap(1)} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="studio-engraved" title="Quieter music needs a lower level to move the needles">0 VU at</span>
        <Segmented
          label="Level that reads 0 VU"
          options={VU_REFERENCES.map((db) => ({ id: String(db), label: `${db} dBFS`.replace("-", "−") }))}
          value={String(reference)}
          onChange={(id) => useStudioStore.getState().change({ vuReference: VU_REFERENCES.find((db) => String(db) === id)! })}
        />
      </div>
    </div>
  );
}
