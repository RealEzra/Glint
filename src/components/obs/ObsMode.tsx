import { useEffect } from "react";
import { ObsWidgetRenderer } from "@/components/obs/ObsWidgetRenderer";
import { readChangeMs } from "@/lib/obs";
import { type ObsAlign, type ObsAnimation, type ObsFont, type ObsLayout, type ObsTheme } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** The stream overlay, which OBS opens as a page of its own. */
export function ObsMode() {
  const params = new URLSearchParams(window.location.search);
  const layout = (params.get("layout") as ObsLayout) || "glass-pill";
  const theme = (params.get("theme") as ObsTheme) || "glass";
  const font = (params.get("font") as ObsFont) || "system";
  const animation = (params.get("anim") as ObsAnimation) || "slide-up";
  const autoHide = params.get("autohide") !== "0";
  const changeMs = readChangeMs(params.get("change"));
  const showLyrics = params.get("lyrics") !== "0";
  const showEq = params.get("eq") !== "0";
  const showProgress = params.get("progress") !== "0";
  const showAlbum = params.get("album") === "1";
  const showTimestamps = params.get("time") === "1";
  const showCover = params.get("cover") !== "0";
  const flip = params.get("flip") === "1";
  const glow = params.get("glow") !== "0";
  const scale = Math.max(0.7, Math.min(2.0, Number(params.get("scale") || "1") || 1));
  const number = (key: string, min: number, max: number, usual: number) => {
    const wanted = parseFloat(params.get(key) ?? "");
    return Number.isNaN(wanted) ? usual : Math.max(min, Math.min(max, wanted));
  };
  const opacity = number("opacity", 0, 1, 0.84);
  const radius = number("radius", 0, 36, 20);
  const accentOverride = params.get("accent") || "";
  const align = (params.get("align") as ObsAlign) || "left";

  const startNativeWatcher = usePlayerStore((s) => s.startNativeWatcher);
  const tickProgress = usePlayerStore((s) => s.tickProgress);
  // Viewers shouldn't see an old song
  const connectionLost = usePlayerStore((s) => s.connectionLost);
  useEffect(() => {
    const stopWatcher = startNativeWatcher();
    const id = window.setInterval(() => tickProgress(), 1000);
    return () => {
      stopWatcher();
      window.clearInterval(id);
    };
  }, [startNativeWatcher, tickProgress]);

  useEffect(() => {
    document.documentElement.classList.add("obs-transparent");
    return () => document.documentElement.classList.remove("obs-transparent");
  }, []);

  return (
    <div className="flex h-full w-full items-center bg-transparent">
      <ObsWidgetRenderer
        layout={layout}
        theme={theme}
        font={font}
        animation={animation}
        autoHide={autoHide}
        changeMs={changeMs}
        showLyrics={showLyrics}
        showEq={showEq}
        showProgress={showProgress}
        showAlbum={showAlbum}
        showTimestamps={showTimestamps}
        showCover={showCover}
        flip={flip}
        glow={glow}
        scale={scale}
        opacity={opacity}
        radius={radius}
        accentOverride={accentOverride}
        align={align}
        forceHidden={connectionLost}
      />
    </div>
  );
}
