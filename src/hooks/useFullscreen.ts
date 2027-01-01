import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isAndroidRuntime, isMainWindow, isTauriRuntime } from "@/lib/runtime";

function canFill(): boolean {
  if (isAndroidRuntime()) return false;
  if (isTauriRuntime()) return isMainWindow();
  return Boolean(document.fullscreenEnabled && document.documentElement.requestFullscreen);
}

const isFull = async () => (isTauriRuntime() ? getCurrentWindow().isFullscreen() : document.fullscreenElement !== null);

async function setFull(on: boolean) {
  if (isTauriRuntime()) await getCurrentWindow().setFullscreen(on);
  else if (on) await document.documentElement.requestFullscreen();
  else if (document.fullscreenElement) await document.exitFullscreen();
}

/** Real full screen while `active`. When that ends, it leaves the full screen it started. */
export function useFullscreen(active: boolean) {
  const [supported] = useState(canFill);
  const [on, setOn] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (!active || !supported) return;
    const check = () => void isFull().then(setOn, () => {});
    check();
    // The window can also leave full screen by itself, such as with the browser's own Escape
    document.addEventListener("fullscreenchange", check);
    window.addEventListener("resize", check);
    return () => {
      document.removeEventListener("fullscreenchange", check);
      window.removeEventListener("resize", check);
      if (started.current) void setFull(false).catch(() => {});
      started.current = false;
      setOn(false);
    };
  }, [active, supported]);

  const set = useCallback(async (next: boolean) => {
    try {
      await setFull(next);
      started.current = next;
      setOn(next);
    } catch (e) {
      console.warn("Couldn't change full screen:", e);
    }
  }, []);

  return { supported, on, set };
}
