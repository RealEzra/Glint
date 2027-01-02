import { useEffect } from "react";
import { KeyboardMusic, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MIDI_KNOBS, midiLabel, type MidiTarget } from "@/lib/effects/midi";
import { useMidiStore } from "@/lib/effects/midiController";
import { CUTS, HOLD_EFFECTS } from "@/lib/local/effects";

/** For knobs and pads on real hardware. Only shown where the browser can talk to it. */
export function MidiOptions({ visible }: { visible: boolean }) {
  const status = useMidiStore((s) => s.status);
  const names = useMidiStore((s) => s.names);
  const learning = useMidiStore((s) => s.learning);
  const { connect, disconnect, learn } = useMidiStore.getState();

  useEffect(() => {
    if (!visible) learn(null);
  }, [visible, learn]);

  if (status !== "on") {
    return (
      <div className="space-y-1.5">
        <Button variant="outline" size="sm" className="w-full" disabled={status === "asking"} onClick={() => void connect()}>
          <KeyboardMusic /> {status === "asking" ? "Waiting for permission..." : "Connect a MIDI controller"}
        </Button>
        {status === "refused" && (
          <p role="alert" className="text-xs text-destructive">Glint wasn't allowed to use MIDI, or the controller is in use by another app.</p>
        )}
      </div>
    );
  }
  return (
    <section aria-label="MIDI controller" className="space-y-2.5">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="fx-heading">MIDI controller</h3>
          <p className="truncate text-xs text-muted-foreground">{names.length > 0 ? names.join(", ") : "Nothing plugged in yet. It's picked up as soon as it is."}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={disconnect}>Disconnect</Button>
      </div>
      <p role="status" className="text-xs text-muted-foreground">
        {!learning
          ? "Choose something below, then use the control you want for it."
          : MIDI_KNOBS.some((k) => k.id === learning)
            ? "Now turn a knob or move a fader."
            : "Now press a key, pad or button."}
      </p>
      <div className="fx-midi">
        {[...MIDI_KNOBS, ...HOLD_EFFECTS, ...CUTS.map(({ id, label }) => ({ id, label: `No ${label.toLowerCase()}` }))].map(({ id, label }) => <MidiRow key={id} id={id} label={label} />)}
      </div>
    </section>
  );
}

function MidiRow({ id, label }: { id: MidiTarget; label: string }) {
  const source = useMidiStore((s) => s.map[id]);
  const waiting = useMidiStore((s) => s.learning === id);
  const { learn, forget } = useMidiStore.getState();
  return (
    <div className="fx-midi-row" data-waiting={waiting}>
      <button type="button" aria-pressed={waiting} onClick={() => learn(waiting ? null : id)}>
        <span>{label}</span>
        <span className="whitespace-normal text-right text-muted-foreground tabular-nums">{waiting ? "Waiting..." : source ? midiLabel(source) : "Not set"}</span>
      </button>
      {source && !waiting && (
        <button type="button" aria-label={`Forget the control for ${label.toLowerCase()}`} title="Forget" onClick={() => forget(id)}><X aria-hidden /></button>
      )}
    </div>
  );
}
