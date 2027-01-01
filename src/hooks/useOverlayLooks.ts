import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { overlayLooks } from "@/lib/obs";
import { isMainWindow } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";

/** Each new look loads the overlay again, so it waits until someone stops moving a slider. */
const SEND_AFTER_MS = 400;

/** Gives the server the overlay's design and the presets, so what's open in OBS follows them. */
export function useOverlayLooks() {
  useEffect(() => {
    if (!isMainWindow()) return;
    let sent = "";
    let timer = 0;
    const send = () => {
      const looks = overlayLooks(useAppStore.getState());
      const now = JSON.stringify(looks);
      if (now === sent) return;
      invoke("sync_overlay_looks", { looks }).then(() => (sent = now), () => {});
    };
    send();
    const stop = useAppStore.subscribe(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(send, SEND_AFTER_MS);
    });
    return () => {
      stop();
      window.clearTimeout(timer);
    };
  }, []);
}
