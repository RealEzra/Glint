import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getAndroidBridge, isMainWindow } from "@/lib/runtime";
import { rememberBackground } from "@/lib/theme/startLook";
import { showsDark, useAppStore } from "@/store/appStore";

/** By then every color has finished changing. */
const SETTLE_MS = 1500;

/** Remembers the page's background, so Glint can open with it before anything has loaded. */
export function useStartBackground() {
  const dark = useAppStore(showsDark);
  const party = useAppStore((s) => s.partyMode);
  const look = useAppStore((s) => [s.uiStyle, s.activeAccentHex, s.customTheme.enabled, s.customTheme.surfaceHex].join());
  useEffect(() => {
    if (party) return;
    const timer = window.setTimeout(() => {
      const color = rememberBackground(dark);
      if (!color) return;
      getAndroidBridge()?.rememberBackground?.(color);
      if (isMainWindow()) void invoke("remember_background", { color }).catch(() => {});
    }, SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [dark, party, look]);
}
