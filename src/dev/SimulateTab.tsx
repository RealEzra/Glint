import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { Section, Small, useAnswer, useAsk } from "@/dev/parts";
import { GROUPS, type SimInfo } from "@/dev/sims/types";
import { Input } from "@/components/ui/input";

interface Run {
  id: string;
  value?: string;
}

/** Kept while the tab is closed. */
let last: Run | null = null;
const values = new Map<string, string>();

export function SimulateTab() {
  const ask = useAsk();
  const [sims] = useAnswer<{ list: SimInfo[]; mayChange: boolean }>("simulations");
  const [search, setSearch] = useState("");
  const [again, setAgain] = useState(last);
  const run = (next: Run) => {
    setAgain((last = next));
    void ask("simulate", next);
  };
  if (!sims) return <p className="p-4 text-xs text-muted-foreground">Waiting for Glint's main window…</p>;
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = sims.list.filter((s) => words.every((w) => `${s.name} ${s.group} ${s.about ?? ""} ${s.choices?.map((c) => c.name).join(" ") ?? ""}`.toLowerCase().includes(w)));
  const repeated = sims.list.find((s) => s.id === again?.id);

  return (
    <div>
      <div className="sticky top-0 z-10 space-y-2 border-b border-border bg-background p-2">
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search what to simulate" aria-label="Search simulations" className="h-7 text-xs md:text-xs" />
        {repeated && <Small className="w-full justify-center" onClick={() => run(again!)}><RotateCcw /> Run again: {repeated.name}</Small>}
      </div>
      {shown.length === 0 && <p className="p-4 text-center text-xs text-muted-foreground">Nothing like that here.</p>}
      {GROUPS.map((group) => {
        const own = shown.filter((s) => s.group === group);
        return own.length > 0 && (
          <Section key={group} title={group}>
            <div className="space-y-1">{own.map((sim) => <SimRow key={sim.id} sim={sim} blocked={Boolean(sim.changesData) && !sims.mayChange} onRun={run} />)}</div>
          </Section>
        );
      })}
    </div>
  );
}

function SimRow({ sim, blocked, onRun }: { sim: SimInfo; blocked: boolean; onRun: (run: Run) => void }) {
  const [value, setValue] = useState(values.get(sim.id) ?? sim.choices?.[0].id ?? sim.input?.value);
  const change = (next: string) => {
    values.set(sim.id, next);
    setValue(next);
  };
  const field = "h-7 max-w-36 min-w-0 rounded-md border border-border bg-background px-1.5 text-xs";
  return (
    <div className="flex min-h-7 items-center gap-2">
      <div className="min-w-0 flex-1 text-xs">
        <p className="leading-tight">{sim.name}</p>
        {(blocked || sim.about) && <p className="text-[11px] leading-tight text-muted-foreground">{blocked ? "Needs test data. See Data." : sim.about}</p>}
      </div>
      {sim.choices && (
        <select value={value} onChange={(e) => change(e.target.value)} aria-label={`${sim.name}: which`} className={field}>
          {sim.choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      )}
      {sim.input && <input type={sim.input.type} value={value} onChange={(e) => change(e.target.value)} aria-label={sim.input.label} className={`${field} ${sim.input.type === "datetime-local" ? "max-w-44" : ""}`} />}
      <Small disabled={blocked} aria-label={`Run ${sim.name}`} onClick={() => onRun({ id: sim.id, value })}>Run</Small>
    </div>
  );
}
