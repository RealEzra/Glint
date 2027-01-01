import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { CopyButton, useAnswer } from "@/dev/parts";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const LOOK_MS = 1000;

/** Kept while the tab is closed. */
let keptOpen: ReadonlySet<string> = new Set(["Player"]);
let keptSearch = "";

const json = (value: unknown) => JSON.stringify(value, null, 2);

export function StateTab() {
  const [state] = useAnswer<Record<string, unknown>>("state", LOOK_MS);
  const [open, setOpen] = useState(keptOpen);
  const [search, setSearch] = useState(keptSearch);
  if (!state) return <p className="p-4 text-xs text-muted-foreground">Looking…</p>;
  const wanted = search.trim().toLowerCase();
  const toggle = (name: string) =>
    setOpen((before) => {
      const next = new Set(before);
      if (!next.delete(name)) next.add(name);
      return (keptOpen = next);
    });
  return (
    <div>
      <div className="sticky top-0 z-10 flex gap-1.5 border-b border-border bg-background p-2">
        <Input value={search} onChange={(e) => setSearch((keptSearch = e.target.value))} placeholder="Search names and values" aria-label="Search the state" className="h-7 text-xs md:text-xs" />
        <CopyButton text={() => json(state)} label="Copy all" />
      </div>
      {Object.entries(state).map(([name, value]) => {
        const lines = json(value).split("\n");
        // Which part it's in matters as much as the line
        const shown = wanted && !name.toLowerCase().includes(wanted) ? lines.filter((l) => l.toLowerCase().includes(wanted)) : lines;
        if (shown.length === 0) return null;
        const isOpen = wanted !== "" || open.has(name);
        return (
          <section key={name} className="border-b border-border">
            <div className="flex items-center gap-2 pr-2">
              <button type="button" aria-expanded={isOpen} onClick={() => toggle(name)} className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 px-3 py-2 text-left text-xs font-semibold hover:bg-accent/60">
                <ChevronRight className={cn("size-3.5 shrink-0 transition-transform", isOpen && "rotate-90")} /> {name}
              </button>
              {isOpen && <CopyButton text={() => json(value)} />}
            </div>
            {isOpen && <pre className="px-3 pb-3 font-mono text-[11px] leading-[1.45] whitespace-pre-wrap select-text wrap-anywhere">{shown.join("\n")}</pre>}
          </section>
        );
      })}
    </div>
  );
}
