import { type CSSProperties, useEffect, useRef, useState } from "react";
import { useReducedMotion } from "@/lib/motion";
import { heartShines, STAR_PATH } from "@/lib/party/star";
import { useAppStore } from "@/store/appStore";

const FAR = 20;
/** Between the corners and the sides, so they don't look like a cross. */
const WAYS = [-62, 28, 118, 208].map((degrees) => {
  const angle = (degrees * Math.PI) / 180;
  return { "--x": `${(Math.cos(angle) * FAR).toFixed(1)}px`, "--y": `${(Math.sin(angle) * FAR).toFixed(1)}px` } as CSSProperties;
});

/** Four small stars fly out of the heart, once, when it was pressed for this song. `pressed` says so before the song is saved. */
export function useHeartStars(song: string | undefined, saved: boolean) {
  const reduced = useReducedMotion();
  const on = useAppStore((s) => s.surprises && s.animationPreset !== "minimal") && !reduced;
  const pressedFor = useRef<string | null>(null);
  const [flying, setFlying] = useState(0);
  useEffect(() => {
    if (heartShines(pressedFor.current, song, saved)) setFlying((n) => n + 1);
    else setFlying(0);
    pressedFor.current = null;
  }, [song, saved]);
  return {
    pressed: () => void (pressedFor.current = !saved && on && song ? song : null),
    stars: on && flying > 0 ? <HeartStars key={flying} onEnd={() => setFlying(0)} /> : null,
  };
}

export function HeartStars({ onEnd }: { onEnd: () => void }) {
  return (
    <span aria-hidden className="party-burst" onAnimationEnd={onEnd}>
      {WAYS.map((style, i) => <svg key={i} viewBox="0 0 24 24" style={style}><path d={STAR_PATH} /></svg>)}
    </span>
  );
}
