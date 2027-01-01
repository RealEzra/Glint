import { useState } from "react";
import { Small, Section, useAnswer, useAsk } from "@/dev/parts";
import type { BeginFrom } from "@/dev/restart";
import { Switch } from "@/components/ui/switch";
import type { DevState } from "@/lib/dev/devState";
import { OUTSIDE } from "@/lib/dev/simulating";
import { cn } from "@/lib/utils";

export interface DataState extends DevState {
  canSwitch: boolean;
  canOpenWindow: boolean;
  outside: { id: string; on: boolean }[];
}

const BEGIN: { from: BeginFrom; name: string; about: string }[] = [
  { from: "copy", name: "A copy of my data", about: "Library, playlists, history and settings. Accounts, passwords and lights stay behind." },
  { from: "empty", name: "An empty Glint", about: "As if it was just installed." },
  { from: "library", name: "A made-up library", about: "Songs that don't exist, with years of listening history." },
];

export function DataTab() {
  const [data, again] = useAnswer<DataState>("data");
  const ask = useAsk();
  /** What a second press does. Glint closes, so one press by accident isn't enough. */
  const [sure, setSure] = useState<{ test: boolean; from?: BeginFrom } | null>(null);
  if (!data) return <p className="p-4 text-xs text-muted-foreground">Waiting for Glint's main window…</p>;
  if (!data.canSwitch) {
    return <p className="p-4 text-xs text-muted-foreground">The demo has only made-up data, so there's nothing to switch. It starts over when you reload the page.</p>;
  }
  const choose = (test: boolean, from?: BeginFrom) => (sure && sure.test === test && sure.from === from ? void ask("chooseData", sure) : setSure({ test, from }));
  const asks = (test: boolean, from?: BeginFrom) => sure?.test === test && sure.from === from;
  const restarts = data.development ? "Press again. Glint closes, then start it again" : "Press again to restart Glint";

  return (
    <div onPointerLeave={() => setSure(null)}>
      <Section title="What Glint uses">
        <div className="grid grid-cols-2 gap-2">
          {[false, true].map((test) => {
            const used = data.testData === test;
            return (
              <button
                key={String(test)}
                type="button"
                aria-pressed={used}
                disabled={used}
                onClick={() => choose(test)}
                className={cn("rounded-lg border p-3 text-left text-xs", used ? "border-primary bg-primary/10" : "cursor-pointer border-border hover:bg-accent")}
              >
                <span className="block text-sm font-semibold">{test ? "Test data" : "My data"}</span>
                <span className="mt-1 block text-muted-foreground">{asks(test) ? `${restarts}.` : used ? "In use now" : test ? "Try anything. Your own data can't change." : "Your real library and history."}</span>
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">Both use the same music files. Glint never changes or deletes those.</p>
      </Section>
      <Section title="Begin the test data again">
        <div className="space-y-1.5">
          {BEGIN.map(({ from, name, about }) => (
            <div key={from} className="flex items-center justify-between gap-3">
              <div className="min-w-0 text-xs">
                <p className="font-medium">{name}</p>
                <p className="text-[11px] text-muted-foreground">{about}</p>
              </div>
              <Small onClick={() => choose(true, from)} active={asks(true, from)}>{asks(true, from) ? "Press again" : "Begin"}</Small>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">What's in the test data now is gone then. Glint restarts.</p>
      </Section>
      {data.testData && (
        <Section title="What test data may reach">
          <div className="space-y-2">
            {OUTSIDE.map(({ id, name, about }) => (
              <label key={id} className="flex items-center justify-between gap-3 text-xs">
                <span>
                  <span className="block font-medium">{name}</span>
                  <span className="block text-[11px] text-muted-foreground">{about}</span>
                </span>
                <Switch checked={data.outside.find((o) => o.id === id)?.on ?? false} onCheckedChange={(on) => void ask("allowOutside", { id, on }).then(again)} />
              </label>
            ))}
          </div>
        </Section>
      )}
      {!data.development && (
        <Section title="Dev tools">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] text-muted-foreground">Goes back to your own data and restarts Glint. The test data stays for next time.</p>
            <Small onClick={() => void ask("turnOff")}>Turn off</Small>
          </div>
        </Section>
      )}
    </div>
  );
}
