import { type ComponentType, type ReactNode, useState, useSyncExternalStore } from "react";
import { DataTab } from "@/dev/DataTab";
import { InfoTab } from "@/dev/InfoTab";
import { LogsTab } from "@/dev/LogsTab";
import { PerformanceTab } from "@/dev/PerformanceTab";
import { SnapshotButton } from "@/dev/SnapshotButton";
import { StateTab } from "@/dev/StateTab";
import { SayContext, Small, SourceContext, useAsk, useSource } from "@/dev/parts";
import { SimulateTab } from "@/dev/SimulateTab";
import type { DevSource } from "@/dev/source";
import { cn } from "@/lib/utils";

const TABS: { id: string; name: string; Tab: ComponentType }[] = [
  { id: "simulate", name: "Simulate", Tab: SimulateTab },
  { id: "logs", name: "Logs", Tab: LogsTab },
  { id: "state", name: "State", Tab: StateTab },
  { id: "performance", name: "Speed", Tab: PerformanceTab },
  { id: "info", name: "Info", Tab: InfoTab },
  { id: "data", name: "Data", Tab: DataTab },
];

/** Where it was when it was closed. */
let lastTab = TABS[0].id;

/** All of the dev tools, without the window or panel they're in. */
export function DevTools({ source, buttons }: { source: DevSource; buttons?: ReactNode }) {
  const [tab, setTab] = useState(lastTab);
  const [said, setSaid] = useState<string | null>(null);
  const { Tab } = TABS.find((t) => t.id === tab) ?? TABS[0];
  return (
    <SourceContext.Provider value={source}>
      <SayContext.Provider value={setSaid}>
        <div className="flex h-full flex-col bg-background text-foreground">
          <div className="flex items-center gap-1 border-b border-border pr-1.5 pl-1">
            <div role="tablist" aria-label="Dev tools" className="flex min-w-0 flex-1 overflow-x-auto">
              {TABS.map(({ id, name }) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  onClick={() => setTab((lastTab = id))}
                  className={cn("cursor-pointer border-b-2 border-transparent px-2.5 py-2.5 text-xs text-muted-foreground hover:text-foreground", tab === id && "border-primary font-semibold text-foreground")}
                >
                  {name}
                </button>
              ))}
            </div>
            {buttons}
          </div>
          <Active />
          {(tab === "logs" || tab === "info") && <SnapshotButton />}
          {said && (
            <p role="alert" className="flex items-center justify-between gap-2 border-b border-red-500/40 bg-red-500/10 px-3 py-2 text-xs wrap-anywhere">
              {said} <Small onClick={() => setSaid(null)}>Hide</Small>
            </p>
          )}
          <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto overscroll-contain"><Tab /></div>
        </div>
      </SayContext.Provider>
    </SourceContext.Provider>
  );
}

/** What's made up right now, whichever tab is open. */
function Active() {
  const source = useSource();
  const ask = useAsk();
  const active = useSyncExternalStore(source.subscribeStatus, source.status);
  if (active.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1 border-b border-border bg-fuchsia-500/10 px-2 py-1.5">
      {active.map(({ id, name }) => <Small key={id} className="h-6" aria-label={`End ${name}`} onClick={() => void ask("end", { id })}>{name} ✕</Small>)}
      <Small className="ml-auto h-6" onClick={() => void ask("endAll")}>Stop everything</Small>
    </div>
  );
}
