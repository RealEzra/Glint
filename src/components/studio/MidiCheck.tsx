import { useEffect, useState } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { MidiMeter } from "@/lib/effects/midiCheck";
import { canReadDirectly, setMidiMeter, useMidiStore } from "@/lib/effects/midiController";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";
import { version } from "../../../package.json";

const ms = (v: number) => `${v.toFixed(1)} ms`;

/** Shows how late a controller's keys reach Glint, and lets people try the other way to read it. */
export function MidiCheck({ onClose }: { onClose: () => void }) {
  const { names, direct, status, setDirect } = useMidiStore();
  const [meter, setMeter] = useState(() => new MidiMeter());
  const [, look] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setMidiMeter(meter);
    const timer = window.setInterval(() => look((n) => n + 1), 250);
    return () => {
      window.clearInterval(timer);
      setMidiMeter(null);
    };
  }, [meter]);

  const sound = usePlayerStore.getState().along()?.sound?.context;
  const { waits } = meter;
  const rates = Object.entries(meter.rates(performance.now()));
  const rows: [string, string][] = [
    ["Controller", names.join(", ") || "None"],
    ["Read by", direct ? "Glint itself" : "The web page"],
    ["Keys so far", `${meter.notes.length}`],
    ["From the computer to Glint", waits ? `${ms(waits.usual)}, at most ${ms(waits.longest)}` : "Play a few keys"],
    ["Messages each second", rates.map(([kind, n]) => `${n} ${kind}`).join(", ") || "None"],
    ["Keys that came twice", `${meter.twice}`],
    ["From Glint to the speakers", sound ? `${ms(sound.baseLatency * 1000)} + ${ms((sound.outputLatency || 0) * 1000)}` : "Unknown"],
  ];
  const copy = async () => {
    const text = [`Glint ${version}`, navigator.userAgent, ...rows.map(([name, value]) => `${name}: ${value}`), `Last keys: ${meter.last.map((n) => ms(n.waited)).join(", ")}`].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      useMessageStore.getState().show("Copied the numbers");
    } catch {
      useMessageStore.getState().showError("The numbers couldn't be copied.");
    }
  };
  const change = async (on: boolean) => {
    setBusy(true);
    await setDirect(on);
    setBusy(false);
    setMeter(new MidiMeter());
    if (on && !useMidiStore.getState().direct) useMessageStore.getState().showError("Glint couldn't open the controller by itself. Close other programs that use it, and try again.");
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>MIDI check</DialogTitle>
          <DialogDescription>If keys sound late, play about 20 of them here to see where the time goes.</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          {rows.map(([name, value]) => (
            <div key={name} className="contents">
              <dt className="text-muted-foreground">{name}</dt>
              <dd className="min-w-0 break-words text-right tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {canReadDirectly() && (
          <label className="flex items-center justify-between gap-4 rounded-xl border p-3 text-sm">
            <span>
              <span className="block font-medium">Read the controller directly</span>
              <span className="block text-xs text-muted-foreground">Try this when keys sound late. Other programs may not be able to use the controller meanwhile.</span>
            </span>
            <Switch checked={direct} disabled={busy || status === "asking"} onCheckedChange={(on) => void change(on)} aria-label="Read the controller directly" />
          </label>
        )}
        <div className="flex justify-end">
          <Button variant="outline" onClick={() => void copy()}><Copy /> Copy the numbers</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
