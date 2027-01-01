import { type CSSProperties, useEffect, useMemo, useState } from "react";
import { loadLocalCover } from "@/lib/local/covers";
import type { LocalTrack } from "@/lib/local/types";
import { coverTint, tintVars } from "@/lib/theme/coverTint";
import { coverPalette, type CoverPalette } from "@/lib/theme/palette";
import { showsDark, useAppStore } from "@/store/appStore";

/** Pages seen before have their colors right away. */
const known = new WeakMap<LocalTrack, CoverPalette>();

function useCoverPalette(track: LocalTrack | undefined, enabled: boolean): CoverPalette | null {
  const [palette, setPalette] = useState(() => (track && known.get(track)) ?? null);
  useEffect(() => {
    if (!enabled) return;
    if (!track || track.missing) return setPalette(null);
    let cancelled = false;
    void loadLocalCover(track)
      .then((url) => (url ? coverPalette(url) : null))
      .then((found) => {
        if (found) known.set(track, found);
        if (!cancelled) setPalette(found);
      });
    return () => {
      cancelled = true;
    };
  }, [track, enabled]);
  return enabled ? palette : null;
}

/** A page that takes its colors from its own cover, whatever is playing. `track` is the song the cover comes from. */
export function CoverPage({ track, children }: { track: LocalTrack | undefined; children: React.ReactNode }) {
  const isDark = useAppStore(showsDark);
  // The same choice that decides whether the player's cover colors the app
  const enabled = useAppStore((s) => !s.customTheme.enabled && (s.uiStyle === "material" ? s.dynamicColors : s.adaptiveControls));
  const palette = useCoverPalette(track, enabled);
  const vars = useMemo(() => palette && tintVars(coverTint(palette, isDark), isDark), [palette, isDark]);
  return (
    <div className="cover-page relative space-y-4" data-tinted={vars ? "" : undefined} style={(vars ?? undefined) as CSSProperties | undefined}>
      {vars && <div key={`${vars["--wash-1"]}${vars["--wash-2"]}`} aria-hidden className="cover-wash" />}
      {children}
    </div>
  );
}
