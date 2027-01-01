import { type CSSProperties, useEffect, useRef, useState } from "react";
import { useMusicPulse } from "@/hooks/useMusicPulse";
import { coverPalette, oklchToRgb } from "@/lib/theme/palette";
import { showsAlbumWash, washColors } from "@/lib/theme/appWash";
import { cn } from "@/lib/utils";
import { showsDark, useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** The cover to color the window with, or null for the plain background. */
export function useAppBackdrop(): string | null {
  const on = useAppStore((s) => s.appBackdrop && showsAlbumWash(s.uiStyle));
  const coverUrl = usePlayerStore((s) => s.track?.coverUrl);
  return (on && coverUrl) || null;
}

function useWindowHidden(): boolean {
  const [hidden, setHidden] = useState(document.hidden);
  useEffect(() => {
    const update = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return hidden;
}

interface Wash {
  id: number;
  colors: string[];
}

const FADE_MS = 1200;
let nextId = 1;

/**
 * The album's colors behind every page. It's only gradients, faded with opacity, so it costs next to nothing.
 * `still` holds it while something covers it.
 */
export function AppBackdrop({ coverUrl, still }: { coverUrl: string; still: boolean }) {
  const dark = useAppStore(showsDark);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const drifts = useAppStore((s) => s.ambientMotion);
  const hidden = useWindowHidden();
  const [washes, setWashes] = useState<Wash[]>([]);
  const moves = isPlaying && !still && !hidden;
  const swell = useRef<HTMLDivElement | null>(null);
  useMusicPulse(swell, moves);

  useEffect(() => {
    let current = true;
    void coverPalette(coverUrl).then((palette) => {
      if (!current) return;
      const colors = palette && washColors(palette, dark).map((c) => `rgb(${oklchToRgb(c).join(" ")})`);
      setWashes((shown) => (colors ? [...shown.slice(-1), { id: nextId++, colors }] : []));
    });
    return () => {
      current = false;
    };
  }, [coverUrl, dark]);

  // Each one covers the last completely, so the old one can go as soon as the new one is there
  useEffect(() => {
    if (washes.length < 2) return;
    const timer = window.setTimeout(() => setWashes((shown) => shown.slice(-1)), FADE_MS);
    return () => window.clearTimeout(timer);
  }, [washes]);

  const top = washes[washes.length - 1];
  return (
    <div aria-hidden className="app-backdrop pointer-events-none absolute inset-0 overflow-hidden" data-moving={moves && drifts}>
      {washes.map(({ id, colors }) => (
        <div key={id} className="app-wash absolute inset-0" style={washStyle(colors)}>
          <div className={cn("app-wash-colors absolute -inset-[15%]", drifts && "app-wash-drift")} />
        </div>
      ))}
      {top && (
        <div ref={swell} className="absolute inset-0" style={washStyle(top.colors)}>
          <div className="app-wash-swell absolute inset-0" />
        </div>
      )}
    </div>
  );
}

const washStyle = (colors: string[]) => ({ "--wash-0": colors[0], "--wash-1": colors[1], "--wash-2": colors[2] }) as CSSProperties;
