import { useEffect, useState } from "react";
import type { LightMode, Lights } from "@/lib/lights/lights";
import { invoke } from "@/lib/native";
import { hasDesktopPages } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { useMessageStore } from "@/store/messageStore";

export const LIGHT_MODE_LABELS: Record<LightMode, string> = {
  calm: "Calm",
  beat: "Beat",
  spectrum: "Spectrum",
};
const LIGHTS_POLL_MS = 5000;

/** The smart lights and a way to turn them on or off. Null while there are none. */
export function useLightsToggle() {
  const route = useAppStore((s) => s.route);
  const [lights, setLights] = useState<Lights | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!hasDesktopPages()) return;
    let active = true;
    const load = () => {
      if (document.hidden) return;
      void invoke<Lights>("get_lights")
        .then((next) => { if (active) setLights(next); })
        .catch(() => {});
    };
    load();
    const id = window.setInterval(load, LIGHTS_POLL_MS);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [route]);

  const toggle = async () => {
    if (!lights || busy) return;
    const nextEnabled = !lights.enabled;
    const prev = lights;
    setBusy(true);
    setLights({ ...lights, enabled: nextEnabled });
    try {
      const saved = await invoke<Lights>("save_lights", { changes: { ...lights, enabled: nextEnabled } });
      setLights(saved);
    } catch (err) {
      setLights(prev);
      useMessageStore.getState().showError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return { lights: lights && lights.devices.length > 0 ? lights : null, busy, toggle };
}
