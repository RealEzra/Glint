import { useEffect, useRef } from "react";
import { BUILD_EVENT, type BuildDetail } from "@/lib/local/buildUp";

/** Sets data-phase and --build-ms on an element while a build-up goes on, without rendering. */
export function useBuildPhase<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const onBuild = (e: Event) => {
      const { phase, ms } = (e as CustomEvent<BuildDetail>).detail;
      const el = ref.current;
      if (!el) return;
      el.dataset.phase = phase;
      el.style.setProperty("--build-ms", `${Math.round(ms)}ms`);
    };
    window.addEventListener(BUILD_EVENT, onBuild);
    return () => window.removeEventListener(BUILD_EVENT, onBuild);
  }, []);
  return ref;
}
