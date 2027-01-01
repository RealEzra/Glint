import { type CSSProperties, useEffect, useState } from "react";
import { loadLocalCover } from "@/lib/local/covers";
import type { LocalTrack } from "@/lib/local/types";
import { coverPalette, type CoverPalette, type Oklch, oklchToRgb } from "@/lib/theme/palette";

/** Dark enough for white text with any cover, and close to the cover's own colors. */
const deep = ({ c, h }: Oklch, l: number, most: number) => `rgb(${oklchToRgb({ l, c: Math.min(c, most), h }).join(" ")})`;

/** Colors for cards without a cover. */
const HUES = { violet: 292, teal: 195, orange: 38, blue: 255, rose: 5 } as const;
export type TintName = keyof typeof HUES;

export function tintStyle(palette: CoverPalette | null, spare: TintName): CSSProperties {
  const [one, two] = palette ? palette.colors : [{ l: 0.5, c: 0.14, h: HUES[spare] }, { l: 0.5, c: 0.14, h: HUES[spare] + 38 }];
  return { "--fy-1": deep(one, 0.45, 0.13), "--fy-2": deep(two, 0.31, 0.1) } as CSSProperties;
}

/** The colors of a cover for a card, or colors of its own while there is none. */
export function useTint(url: string | null | undefined, spare: TintName): CSSProperties {
  const [found, setFound] = useState<{ url: string; palette: CoverPalette | null } | null>(null);
  useEffect(() => {
    if (!url) return;
    let current = true;
    void coverPalette(url).then((palette) => current && setFound({ url, palette }));
    return () => {
      current = false;
    };
  }, [url]);
  // The last colors stay until the new ones are known, so cards don't flash
  return tintStyle(url ? found?.palette ?? null : null, spare);
}

/** A library song's cover, for its colors. */
export function useTrackCover(track: LocalTrack | null | undefined): string | null {
  const [cover, setCover] = useState<{ track: LocalTrack; url: string | null } | null>(null);
  useEffect(() => {
    if (!track || track.missing) return;
    let current = true;
    void loadLocalCover(track).then((url) => current && setCover({ track, url }));
    return () => {
      current = false;
    };
  }, [track]);
  return track ? cover?.url ?? null : null;
}
