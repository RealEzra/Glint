import { useEffect } from "react";
import { getAndroidBridge } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";

/** Opening, swiping and pressing stay smooth this long. */
const SMOOTH_MS = 3000;

/**
 * Android: slows the screen down on pages that never stand still, because every refresh draws the whole screen again and
 * that's what warms a phone. The visualizer's frame rate says how far.
 */
export function useScreenRate(moving: boolean) {
  const fps = useAppStore((s) => s.visualizerFps);
  useEffect(() => {
    const bridge = getAndroidBridge();
    if (!bridge?.limitRefreshRate) return;
    const limit = (hz: number) => bridge.limitRefreshRate?.(hz);
    if (!moving) return limit(0);
    if (fps !== "30") return limit(60);
    let timer = 0;
    const smooth = () => {
      if (!timer) limit(60);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = 0;
        limit(30);
      }, SMOOTH_MS);
    };
    smooth();
    window.addEventListener("pointerdown", smooth, true);
    window.addEventListener("touchmove", smooth, { capture: true, passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", smooth, true);
      window.removeEventListener("touchmove", smooth, true);
    };
  }, [moving, fps]);
}
