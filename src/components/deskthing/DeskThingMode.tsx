import { useEffect } from "react";
import { ScreenWeather } from "@/components/party/AmbientWeather";
import { DeskThingPlayer } from "@/components/deskthing/DeskThingPlayer";
import { useAccentColor } from "@/hooks/useAccentColor";
import { ReconnectingNotice } from "@/components/shared/ReconnectingNotice";
import { isKeyTaken } from "@/lib/playerKeys";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** The player for phones, tablets and the Car Thing. */
export function DeskThingMode() {
  const soloistEnabled = useAppStore((s) => s.soloistEnabled);
  const soloistWsUrl = useAppStore((s) => s.soloistWsUrl);

  const connectSoloist = usePlayerStore((s) => s.connectSoloist);
  const disconnectSoloist = usePlayerStore((s) => s.disconnectSoloist);
  const startNativeWatcher = usePlayerStore((s) => s.startNativeWatcher);
  const tickProgress = usePlayerStore((s) => s.tickProgress);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const previousTrack = usePlayerStore((s) => s.previousTrack);

  useEffect(() => {
    if (!soloistEnabled) return;
    connectSoloist(soloistWsUrl);
    return () => disconnectSoloist();
  }, [soloistEnabled, soloistWsUrl, connectSoloist, disconnectSoloist]);

  useEffect(() => {
    const stopWatcher = startNativeWatcher();
    const id = window.setInterval(() => tickProgress(), 1000);
    return () => {
      stopWatcher();
      window.clearInterval(id);
    };
  }, [startNativeWatcher, tickProgress]);

  useAccentColor();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isKeyTaken(e)) return;
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowRight") {
        nextTrack();
      } else if (e.key === "ArrowLeft") {
        previousTrack();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePlay, nextTrack, previousTrack]);

  return (
    <>
      <ScreenWeather />
      <DeskThingPlayer className="web-player pt-[var(--safe-top)] pr-[var(--safe-right)] pb-[var(--safe-bottom)] pl-[var(--safe-left)]" />
      <ReconnectingNotice />
    </>
  );
}
