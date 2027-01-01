import { useState } from "react";
import { AudioLines } from "lucide-react";
import { Button } from "@/components/ui/button";
import { setListening, useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import { getAndroidBridge, isAndroidRuntime, isDemoMode, isMainWindow } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";

const canListen = () => !isDemoMode() && (isAndroidRuntime() ? Boolean(getAndroidBridge()?.startAudioVisualizer) : isMainWindow());

/** Offers once to let the player move with the music. It doesn't take the focus or cover the controls. */
export function ReactPrompt() {
  const asked = useAppStore((s) => s.reactAsked);
  const listening = useAudioVisualizerStore((s) => s.active);
  const error = useAudioVisualizerStore((s) => s.error);
  const [able] = useState(canListen);
  const [starting, setStarting] = useState(false);
  const [tried, setTried] = useState(false);
  if (!able || asked || listening) return null;

  const turnOn = async () => {
    setStarting(true);
    await setListening(true);
    setStarting(false);
    setTried(true);
  };
  return (
    <section
      aria-label="React to the music"
      className="ambient-chrome solid-panel absolute right-[calc(1.5rem+var(--safe-right))] top-[calc(4rem+var(--safe-top))] z-20 w-80 max-w-[calc(100vw-3rem)] rounded-2xl p-4 shadow-xl"
    >
      <h2 className="flex items-center gap-2 text-sm font-semibold"><AudioLines aria-hidden className="h-4 w-4 text-primary" /> React to the music?</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Glint listens to what's playing, so the cover and background move with it. Nothing is recorded.
      </p>
      {tried && error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={() => useAppStore.getState().applyPrefs({ reactAsked: true })}>Not now</Button>
        <Button size="sm" disabled={starting} onClick={() => void turnOn()}>{tried && error ? "Try again" : "Turn on"}</Button>
      </div>
    </section>
  );
}
