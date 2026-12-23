import { useSyncExternalStore } from "react";
import { isAndroidRuntime } from "@/lib/runtime";

const QUERY = "(orientation: landscape) and (max-height: 600px)";

function subscribe(onChange: () => void) {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** True while the Android app is running on a phone turned sideways. */
export function usePhoneLandscape(): boolean {
  const matches = useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches);
  return matches && isAndroidRuntime();
}
