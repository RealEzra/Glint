import { readableMs, timeOf } from "@/dev/logFilter";
import { FactList, Section, useAnswer } from "@/dev/parts";
import type { Performance } from "@/dev/performance";
import { cn } from "@/lib/utils";

const LOOK_MS = 1000;

const Big = ({ value, unit, about, bad }: { value: string | number; unit?: string; about: string; bad?: boolean }) => (
  <div className="min-w-0 flex-1 rounded-lg border border-border px-3 py-2">
    <p className={cn("text-xl font-semibold tabular-nums", bad && "text-amber-500")}>{value}{unit && <span className="ml-1 text-xs font-normal text-muted-foreground">{unit}</span>}</p>
    <p className="text-[11px] text-muted-foreground">{about}</p>
  </div>
);

export function PerformanceTab() {
  const [now] = useAnswer<Performance>("performance", LOOK_MS);
  if (!now) return <p className="p-4 text-xs text-muted-foreground">Looking…</p>;
  const { frames, calls, longTasks, page } = now;
  return (
    <div>
      <Section title="Frames in the last 5 seconds">
        {frames ? (
          <div className="flex gap-2">
            <Big value={frames.perSecond} about="a second" bad={frames.perSecond < 50} />
            <Big value={frames.longestMs} unit="ms" about="longest wait" bad={frames.longestMs > 100} />
            <Big value={frames.late} about="came late" bad={frames.late > 5} />
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Counting. There are none while Glint's window is hidden.</p>
        )}
      </Section>
      <Section title="What took the longest">
        {calls.length === 0 ? <p className="text-xs text-muted-foreground">No calls yet.</p> : (
          <table className="w-full table-fixed text-xs">
            <thead>
              <tr className="text-right text-[11px] text-muted-foreground [&_th]:pb-1 [&_th]:font-normal">
                <th className="text-left">Call</th><th className="w-12">Times</th><th className="w-16">Average</th><th className="w-16">Longest</th>
              </tr>
            </thead>
            <tbody className="font-mono text-[11px]">
              {calls.map((c) => (
                <tr key={`${c.area} ${c.name}`} className="text-right align-top tabular-nums">
                  <td className="truncate text-left" title={c.name}>{c.name}{c.failed > 0 && <span className="text-red-500"> {c.failed} failed</span>}</td>
                  <td>{c.times}</td><td>{readableMs(c.averageMs)}</td><td className={cn(c.longestMs > 500 && "text-amber-500")}>{readableMs(c.longestMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
      <Section title="Times Glint couldn't react">
        {longTasks === null ? <p className="text-xs text-muted-foreground">This system's web view doesn't tell.</p>
          : longTasks.length === 0 ? <p className="text-xs text-muted-foreground">None so far.</p>
          : <FactList facts={Object.fromEntries(longTasks.map(({ at, ms }) => [timeOf(at), readableMs(ms)]))} />}
      </Section>
      <Section title="Page"><FactList facts={page} /></Section>
    </div>
  );
}
