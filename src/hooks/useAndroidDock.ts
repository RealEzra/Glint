import { useEffect, useRef } from "react";
import { getAndroidBridge } from "@/lib/runtime";
import { DOCK_BRIGHTNESS, useAppStore } from "@/store/appStore";

/** Runs dock mode on Android while the Ambient player is open, and opens it when the phone starts charging. */
export function useAndroidDock() {
  const ambientOpen = useAppStore((s) => s.ambientOpen);
  const setAmbientOpen = useAppStore((s) => s.setAmbientOpen);
  const dockMode = useAppStore((s) => s.shizukuDockMode);
  const quiet = useAppStore((s) => s.shizukuDockDnd);
  const brightness = useAppStore((s) => s.dockBrightness);
  const landscape = useAppStore((s) => s.dockLandscape);
  const onCharge = useAppStore((s) => s.dockOnCharge);
  const openedByCharger = useRef(false);

  useEffect(() => {
    getAndroidBridge()?.setDock?.(ambientOpen && dockMode, quiet, DOCK_BRIGHTNESS[brightness], landscape);
    if (!ambientOpen) openedByCharger.current = false;
  }, [ambientOpen, dockMode, quiet, brightness, landscape]);

  useEffect(() => {
    getAndroidBridge()?.setOpenOnCharge?.(dockMode && onCharge);
  }, [dockMode, onCharge]);

  useEffect(() => {
    const open = () => {
      if (!getAndroidBridge()?.takeDockRequest?.() || useAppStore.getState().ambientOpen) return;
      openedByCharger.current = true;
      setAmbientOpen(true);
    };
    const onDock = (e: Event) => {
      if ((e as CustomEvent<{ open: boolean }>).detail.open) open();
      // Leave the player alone when the user opened it
      else if (openedByCharger.current) setAmbientOpen(false);
    };
    open();
    window.addEventListener("glint-dock", onDock);
    return () => window.removeEventListener("glint-dock", onDock);
  }, [setAmbientOpen]);
}
