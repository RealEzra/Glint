import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Pause, Play, Save, Trash2 } from "lucide-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { entryText, filterEntries, logText, readableMs, timeOf } from "@/dev/logFilter";
import { CopyButton, Small, useAsk, useSource } from "@/dev/parts";
import { type Area, AREAS, type Entry, type Level } from "@/lib/dev/record";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const COLORS: Record<Level, string> = { debug: "text-muted-foreground", info: "text-foreground", warn: "text-amber-500", error: "text-red-500" };
const LEVEL_NAMES: [Level, string][] = [["debug", "Everything"], ["info", "Info and worse"], ["warn", "Warnings and errors"], ["error", "Only errors"]];

/** Kept while the tab is closed. */
let kept = { level: "debug" as Level, hidden: [] as Area[], text: "" };

export function LogsTab() {
  const source = useSource();
  const ask = useAsk();
  const live = useSyncExternalStore(source.subscribe, source.entries);
  const [paused, setPaused] = useState<readonly Entry[] | null>(null);
  const [filter, setFilter] = useState(kept);
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const change = (part: Partial<typeof kept>) => setFilter((f) => (kept = { ...f, ...part }));
  const all = paused ?? live;
  const entries = useMemo(() => filterEntries(all, filter), [all, filter]);

  const scroller = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const rows = useVirtualizer({ count: entries.length, getScrollElement: () => scroller.current, estimateSize: () => 22, overscan: 20, getItemKey: (i) => entries[i].id });
  // Follows the newest one, unless someone scrolled up to read
  useEffect(() => {
    if (atEnd.current && entries.length) rows.scrollToIndex(entries.length - 1, { align: "end" });
  }, [entries, rows]);

  const toggle = (id: number) =>
    setOpen((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-2 border-b border-border p-2">
        <div className="flex gap-1.5">
          <Input value={filter.text} onChange={(e) => change({ text: e.target.value })} placeholder="Filter" aria-label="Filter the logs" className="h-7 text-xs md:text-xs" />
          <select value={filter.level} onChange={(e) => change({ level: e.target.value as Level })} aria-label="Level" className="h-7 rounded-md border border-border bg-background px-1 text-xs">
            {LEVEL_NAMES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap gap-1">
          {AREAS.map((area) => {
            const shown = !filter.hidden.includes(area);
            return (
              <Small key={area} active={shown} className="h-6" onClick={() => change({ hidden: shown ? [...filter.hidden, area] : filter.hidden.filter((a) => a !== area) })}>
                {area}
              </Small>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Small onClick={() => setPaused(paused ? null : live)}>{paused ? <Play /> : <Pause />} {paused ? "Continue" : "Pause"}</Small>
          <CopyButton text={() => logText(entries)} />
          <Small onClick={() => void ask("save", { name: `glint-log-${new Date().toISOString().slice(0, 19).replace(/\D/g, "-")}.txt`, contents: logText(entries) })}><Save /> Save</Small>
          <Small onClick={() => { setPaused(null); void ask("clearLogs"); }}><Trash2 /> Clear</Small>
          <span className="ml-auto text-[11px] text-muted-foreground">{entries.length === all.length ? entries.length.toLocaleString() : `${entries.length.toLocaleString()} of ${all.length.toLocaleString()}`}</span>
        </div>
      </div>
      <div
        ref={scroller}
        onScroll={(e) => (atEnd.current = e.currentTarget.scrollHeight - e.currentTarget.scrollTop - e.currentTarget.clientHeight < 30)}
        className="min-h-0 flex-1 overflow-auto overscroll-contain font-mono text-[11px] leading-[1.45]"
      >
        {entries.length === 0 && <p className="p-4 text-center font-sans text-xs text-muted-foreground">{all.length ? "Nothing matches the filter." : "Nothing happened yet."}</p>}
        <div className="relative" style={{ height: rows.getTotalSize() }}>
          {rows.getVirtualItems().map((row) => {
            const e = entries[row.index];
            return (
              <div key={row.key} ref={rows.measureElement} data-index={row.index} className="absolute inset-x-0 top-0 border-b border-border/40" style={{ transform: `translateY(${row.start}px)` }}>
                <button type="button" aria-expanded={open.has(e.id)} onClick={() => toggle(e.id)} className={cn("flex w-full cursor-pointer gap-2 px-2 py-0.5 text-left hover:bg-accent/60", COLORS[e.level])}>
                  <span className="shrink-0 text-muted-foreground">{timeOf(e.at)}</span>
                  <span className="w-12 shrink-0 text-muted-foreground">{e.from ?? e.area}</span>
                  <span className={cn("min-w-0 flex-1", open.has(e.id) ? "wrap-anywhere" : "truncate")}>{e.text}</span>
                  {e.times > 1 && <span className="shrink-0 rounded bg-muted px-1">×{e.times}</span>}
                  {(e.ms !== undefined || e.running) && <span className={cn("shrink-0", e.ms !== undefined && e.ms > 500 ? "text-amber-500" : "text-muted-foreground")}>{e.running ? "…" : readableMs(e.ms!)}</span>}
                </button>
                {open.has(e.id) && (
                  <div className="space-y-1 px-2 pt-1 pb-2">
                    <pre className="max-h-80 overflow-auto rounded bg-muted/60 p-2 whitespace-pre-wrap select-text wrap-anywhere">{e.details === undefined ? "No details" : JSON.stringify(e.details, null, 2).replace(/\\n/g, "\n  ")}</pre>
                    <CopyButton text={() => entryText(e)} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
