import { useEffect, useRef, useState } from "react";
import { InBackdrop } from "@/components/party/InBackdrop";
import { Met } from "@/components/party/Met";
import { calendarNow } from "@/lib/clock";
import { isHalloween } from "@/lib/party/eggs";
import { useSummon } from "@/lib/party/summon";
import { useReducedMotion } from "@/lib/motion";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

const FIRST_MS = 12_000;
const EVERY_MS = 9 * 60_000;
const DARK_MS = 14_000;

/** On Halloween the lights go out for a moment, and only Luna's eyes are left. */
export function Halloween({ open }: { open: boolean }) {
  const calm = useAppStore((s) => s.animationPreset === "minimal");
  const reduced = useReducedMotion();
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const watches = open && isPlaying && !calm && !reduced;
  const [dark, setDark] = useState(false);
  useEffect(() => {
    if (!watches) return setDark(false);
    let timer = 0;
    const later = (ms: number) => {
      timer = window.setTimeout(() => {
        if (!document.hidden && isHalloween(calendarNow())) setDark(true);
        later(EVERY_MS);
      }, ms);
    };
    later(FIRST_MS);
    return () => window.clearTimeout(timer);
  }, [watches]);
  useSummon("halloween", () => watches && setDark(true));
  useEffect(() => {
    if (!dark) return;
    const timer = window.setTimeout(() => setDark(false), DARK_MS);
    return () => window.clearTimeout(timer);
  }, [dark]);
  if (!dark) return null;
  return (
    <InBackdrop front>
      <div aria-hidden className="party-over party-dark">
        <Met id="halloween" />
        <Eyes />
      </div>
    </InBackdrop>
  );
}

/** How far her pupils go, in the drawing's own units. */
const LOOK = 5;

function Eyes() {
  const ref = useRef<SVGSVGElement | null>(null);
  useEffect(() => {
    const follow = (e: PointerEvent) => {
      const svg = ref.current;
      if (!svg) return;
      const box = svg.getBoundingClientRect();
      const [x, y] = [e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2];
      const far = Math.hypot(x, y) || 1;
      const reach = LOOK * Math.min(1, far / 120);
      svg.style.setProperty("--look-x", `${((x / far) * reach).toFixed(2)}px`);
      svg.style.setProperty("--look-y", `${((y / far) * reach * 0.7).toFixed(2)}px`);
    };
    window.addEventListener("pointermove", follow, { passive: true });
    window.addEventListener("pointerdown", follow, { passive: true });
    return () => {
      window.removeEventListener("pointermove", follow);
      window.removeEventListener("pointerdown", follow);
    };
  }, []);
  return (
    <svg ref={ref} viewBox="0 0 120 40" className="party-eyes">
      {[30, 90].map((x) => (
        <g key={x}>
          <ellipse className="luna-iris" cx={x} cy={20} rx={17} ry={14} />
          <ellipse className="party-pupil pet-black" cx={x} cy={20} rx={5} ry={11} />
          <circle className="party-pupil pet-light" cx={x + 3} cy={14} r={2} />
        </g>
      ))}
    </svg>
  );
}
