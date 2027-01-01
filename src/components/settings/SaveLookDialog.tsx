import { useEffect, useState } from "react";
import { NameDialog } from "@/components/library/NameDialog";
import { SwitchRow } from "@/components/settings/controls";
import { LIGHT_MODE_LABELS } from "@/hooks/useLightsToggle";
import { lightsNow, soundNow } from "@/lib/applyScene";
import { lookFrom } from "@/lib/looks";
import { type SceneLights, sceneParts } from "@/lib/scene";
import { useAppStore } from "@/store/appStore";
import { useMessageStore } from "@/store/messageStore";

/** Asks for a name, and whether the lights and the equalizer are part of it. */
export function SaveLookDialog({ title = "Save this look", onClose }: { title?: string; onClose: () => void }) {
  const [lights, setLights] = useState<SceneLights | null>(null);
  const [withLights, setWithLights] = useState(false);
  const [withSound, setWithSound] = useState(false);
  const equalizerOn = useAppStore((s) => s.equalizerOn);
  useEffect(() => {
    let current = true;
    void lightsNow().then((found) => current && setLights(found));
    return () => {
      current = false;
    };
  }, []);

  const save = (name: string) => {
    const app = useAppStore.getState();
    const scene = { ...(withLights && lights && { lights }), ...(withSound && { sound: soundNow() }) };
    app.setLooks([...app.looks, { ...lookFrom(app, name), id: `look-${Date.now()}`, ...(sceneParts(scene) && { scene }) }]);
    useMessageStore.getState().show(`Saved “${name}”.`);
  };
  return (
    <NameDialog title={title} field="Look name" action="Save" onSubmit={save} onClose={onClose}>
      <div role="group" aria-label="Also remember" className="space-y-3 rounded-xl border px-3 py-2.5">
        {lights && (
          <SwitchRow
            label="Remember the lights"
            desc={lights.enabled ? `On, ${LIGHT_MODE_LABELS[lights.mode]}, ${Math.round(lights.brightness * 100)}% bright` : "Off"}
            checked={withLights}
            onChange={setWithLights}
          />
        )}
        <SwitchRow label="Remember the equalizer" desc={equalizerOn ? "On, the way it is now" : "Off"} checked={withSound} onChange={setWithSound} />
      </div>
    </NameDialog>
  );
}
