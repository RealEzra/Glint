import { getAndroidBridge } from "@/lib/runtime";

const SIDES = ["top", "right", "bottom", "left"] as const;

/** Copies Android's bar and camera cutout sizes into the --safe-* CSS variables, now and whenever they change. */
export function initSafeArea(): void {
  const bridge = getAndroidBridge();
  if (!bridge?.getSafeAreaJson) return;
  const apply = () => {
    try {
      const area = JSON.parse(bridge.getSafeAreaJson!()) as Partial<Record<(typeof SIDES)[number], number>>;
      for (const side of SIDES) {
        document.documentElement.style.setProperty(`--safe-${side}`, `${area[side] ?? 0}px`);
      }
    } catch {
      // keep the current values
    }
  };
  window.addEventListener("glint-safe-area", apply);
  apply();
}
