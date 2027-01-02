import { useSyncExternalStore } from "react";
import { useAppStore } from "@/store/appStore";

const query = typeof window === "undefined" ? null : window.matchMedia("(prefers-reduced-motion: reduce)");

function subscribe(onChange: () => void) {
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

/** Whether the system asks for less motion. */
export function useSystemReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, () => query?.matches ?? false, () => false);
}

/** Whether things that only decorate should hold still, which Glint's own setting asks for too. */
export function useHoldsStill(): boolean {
  const calm = useAppStore((s) => s.animationPreset === "minimal");
  return useReducedMotion() || calm;
}

/** Whether to hold back motion: the system asks for it, and Glint is set to follow. */
export function useReducedMotion(): boolean {
  const follow = useAppStore((s) => s.followSystemMotion);
  return useSystemReducedMotion() && follow;
}
