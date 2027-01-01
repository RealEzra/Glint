import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { MiniPlayerView } from "@/components/mini/MiniPlayerView";
import { useAccentColor } from "@/hooks/useAccentColor";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** The mini widget's own window. */
export function MiniMode() {
  const startNativeWatcher = usePlayerStore((s) => s.startNativeWatcher);
  const tickProgress = usePlayerStore((s) => s.tickProgress);
  const soloistEnabled = useAppStore((s) => s.soloistEnabled);
  const soloistWsUrl = useAppStore((s) => s.soloistWsUrl);

  useEffect(() => {
    const stopWatcher = startNativeWatcher();
    const id = window.setInterval(() => tickProgress(), 1000);
    return () => {
      stopWatcher();
      window.clearInterval(id);
    };
  }, [startNativeWatcher, tickProgress]);

  // The mini window has its own store, so it needs its own Soloist connection to share volume and playback
  useEffect(() => {
    if (!soloistEnabled) return;
    const { connectSoloist, disconnectSoloist } = usePlayerStore.getState();
    connectSoloist(soloistWsUrl);
    return () => disconnectSoloist();
  }, [soloistEnabled, soloistWsUrl]);

  useAccentColor();

  return (
    <MiniPlayerView
      onExit={() => void invoke("set_mini_mode", { enabled: false }).catch(() => {})}
      onOpenGlint={() => void invoke("show_main_window").catch(() => {})}
      onResize={([width, height]) => void invoke("set_widget_size", { width, height }).catch(() => {})}
    />
  );
}
