import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { TvScreen } from "@/components/tv/TvScreen";
import { useAccentColor } from "@/hooks/useAccentColor";
import { useJukebox } from "@/hooks/useJukebox";
import { followMainWindow } from "@/lib/audio/systemAudioVisualizer";
import { fetchWithin } from "@/lib/companion/connection";
import { useLanAddress } from "@/lib/lanAddress";
import { isTauriRuntime } from "@/lib/runtime";
import { appFiles, type TvPrefs, tvParams, tvSearch } from "@/lib/tv";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

const RETRY_MS = 5000;

const closeWindow = () => void invoke("close_tv").catch(() => {});

/** The page Glint has now. Null while it can't be reached, since reloading then would leave an error page behind. */
async function currentPage(): Promise<string | null> {
  try {
    const res = await fetchWithin(RETRY_MS, "/", { cache: "no-store" });
    return res.ok ? await res.text() : null;
  } catch {
    return null;
  }
}

/** Nobody may be around to press a button, so after an error it starts over by itself. */
function StartOver() {
  useEffect(() => {
    const timer = window.setInterval(async () => {
      if (isTauriRuntime() || (await currentPage()) !== null) window.location.reload();
    }, RETRY_MS);
    return () => window.clearInterval(timer);
  }, []);
  return <div className="h-full w-full bg-black" />;
}

function Connected() {
  const inApp = isTauriRuntime();
  const startNativeWatcher = usePlayerStore((s) => s.startNativeWatcher);
  const tickProgress = usePlayerStore((s) => s.tickProgress);
  const serverPort = usePlayerStore((s) => s.serverPort);
  const soloistEnabled = useAppStore((s) => s.soloistEnabled);
  const soloistWsUrl = useAppStore((s) => s.soloistWsUrl);
  const { lanIp } = useLanAddress(inApp);
  useAccentColor();

  useEffect(() => {
    const stopWatcher = startNativeWatcher();
    const id = window.setInterval(() => tickProgress(), 1000);
    return () => {
      stopWatcher();
      window.clearInterval(id);
    };
  }, [startNativeWatcher, tickProgress]);

  // This window has its own store, so it needs its own Soloist connection. Other devices get the music from Glint.
  useEffect(() => {
    if (!inApp || !soloistEnabled) return;
    const { connectSoloist, disconnectSoloist } = usePlayerStore.getState();
    connectSoloist(soloistWsUrl);
    return () => disconnectSoloist();
  }, [inApp, soloistEnabled, soloistWsUrl]);

  useEffect(() => (inApp ? followMainWindow() : undefined), [inApp]);

  // The address decides how it starts, and keeps up with changes made here so that they survive a restart
  const { layout, light } = useAppStore((s) => s.tv);
  const read = useRef(false);
  useEffect(() => {
    if (inApp) return;
    if (!read.current) {
      read.current = true;
      const asked: Partial<TvPrefs> = tvParams(window.location.search);
      if (Object.keys(asked).length > 0) return useAppStore.getState().setTv(asked);
    }
    const write = () => {
      if (new URLSearchParams(window.location.search).has("mode")) {
        window.history.replaceState(window.history.state, "", tvSearch({ layout, light }));
      }
    };
    write();
    // Closing the menu goes back to the address from before it opened
    window.addEventListener("popstate", write);
    return () => window.removeEventListener("popstate", write);
  }, [inApp, layout, light]);

  // Glint may have been updated while it was away
  const lost = usePlayerStore((s) => s.connectionLost);
  const wasLost = useRef(false);
  useEffect(() => {
    if (lost || !wasLost.current) {
      wasLost.current = lost;
      return;
    }
    wasLost.current = false;
    void currentPage().then((page) => {
      const files = page && appFiles(page);
      if (files && files !== appFiles(document.documentElement.outerHTML)) window.location.reload();
    });
  }, [lost]);

  const { on, path, turn } = useJukebox();
  // Phones can't open an address that only works on this device
  const base = inApp
    ? lanIp && `http://${lanIp}:${serverPort}`
    : window.location.protocol.startsWith("http") && !/^(localhost|127\.0\.0\.1|\[::1\])$/i.test(window.location.hostname) && window.location.origin;

  return <TvScreen onExit={inApp ? closeWindow : undefined} jukebox={base ? { on, url: path && base + path, turn } : undefined} phones={base || undefined} />;
}

/** The whole page or window on a TV, tablet or second display. */
export function StandaloneTvMode() {
  return (
    <ErrorBoundary fallback={<StartOver />}>
      <Connected />
    </ErrorBoundary>
  );
}
