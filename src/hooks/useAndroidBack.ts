import { useEffect } from "react";
import { onBackButtonPress } from "@tauri-apps/api/app";
import { getAndroidBridge } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";

/** Closes what's on top, then goes back a page. Leaves Glint only when there's nothing left to go back to. */
function goBack() {
  // Menus, dialogs, panels and the Ambient player all close with Escape, topmost first
  const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  if (!document.body.dispatchEvent(escape)) return;
  const app = useAppStore.getState();
  if (app.canGoBack()) app.goBack();
  else getAndroidBridge()?.leaveApp?.();
}

/** Connects Android's Back button and gesture to Glint's own pages. */
export function useAndroidBack() {
  useEffect(() => {
    // Without this, Android keeps its own Back, which can at least leave the app
    if (!getAndroidBridge()?.leaveApp) return;
    const listener = onBackButtonPress(goBack);
    listener.catch((e) => console.warn("Couldn't follow the Back button:", e));
    return () => void listener.then((l) => l.unregister()).catch(() => {});
  }, []);
}
