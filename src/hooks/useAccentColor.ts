import { useEffect, useRef } from "react";
import { textOnCss } from "@/lib/theme/contrast";
import { applyDynamicAlbumColor, extractDominantColor } from "@/lib/theme/dynamicColor";
import { startAccentHex } from "@/lib/theme/startLook";
import { ACCENT_PRESETS, showsDark, shownUiStyle, useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** The next cover often comes a moment after the song. */
const COVER_WAIT_MS = 400;
/** For the start, until a player has said whether anything is playing. */
const START_WAIT_MS = 2000;

/** Colors the page from the album cover or the chosen accent. */
export function useAccentColor() {
  const uiStyle = useAppStore(shownUiStyle);
  const followsAlbum = useAppStore((s) => (uiStyle === "material" ? s.dynamicColors : s.adaptiveControls));
  const isDark = useAppStore(showsDark);
  const accent = useAppStore((s) => s.accent);
  const customAccent = useAppStore((s) => (s.customTheme.enabled && /^#[0-9a-fA-F]{6}$/.test(s.customTheme.accentHex) ? s.customTheme.accentHex : null));
  const setActiveAccentHex = useAppStore((s) => s.setActiveAccentHex);
  const coverUrl = usePlayerStore((s) => s.track?.coverUrl);
  const heard = usePlayerStore((s) => s.playerHeard || s.track !== null);
  /** The page has an album's color, maybe from the last time it was open. */
  const fromAlbum = useRef(startAccentHex() !== null);

  useEffect(() => {
    if (customAccent) {
      fromAlbum.current = false;
      setActiveAccentHex(customAccent);
      return;
    }
    const usePreset = () => {
      const preset = ACCENT_PRESETS.find((p) => p.id === accent) ?? ACCENT_PRESETS[0];
      const color = isDark ? preset.darkPrimary : preset.lightPrimary;
      const { style } = document.documentElement;
      style.setProperty("--accent-hue", String(preset.hue));
      style.setProperty("--primary", color);
      style.setProperty("--primary-foreground", textOnCss(color));
      style.setProperty("--ring", color);
      fromAlbum.current = false;
      setActiveAccentHex(preset.swatch);
    };
    if (!followsAlbum) return usePreset();
    if (!coverUrl) {
      if (!fromAlbum.current) return usePreset();
      // Going back to the chosen accent right away would flash it before every cover that's a little late
      const timer = window.setTimeout(usePreset, heard ? COVER_WAIT_MS : START_WAIT_MS);
      return () => window.clearTimeout(timer);
    }
    let cancelled = false;
    void extractDominantColor(coverUrl).then((color) => {
      if (cancelled) return;
      if (!color) return usePreset();
      // The rainbow covers it in party mode, so nobody would see it fade
      applyDynamicAlbumColor(color, isDark, useAppStore.getState().partyMode ? 0 : undefined);
      fromAlbum.current = true;
      setActiveAccentHex(color.hex);
    });
    return () => {
      cancelled = true;
    };
  }, [followsAlbum, customAccent, coverUrl, heard, isDark, accent, setActiveAccentHex]);
}
