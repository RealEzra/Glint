/** Small pieces that the tabs of the dev tools share. Plain and dense, because they're for reading. */
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { Copy } from "lucide-react";
import type { DevSource } from "@/dev/source";
import { cn } from "@/lib/utils";

export const SourceContext = createContext<DevSource | null>(null);
export function useSource(): DevSource {
  const source = useContext(SourceContext);
  if (!source) throw new Error("No dev source");
  return source;
}

/** Says what went wrong under the tabs, since Glint's own messages may be what's broken. */
export const SayContext = createContext<(text: string | null) => void>(() => {});

/** Asks for something and says when it can't be done. */
export function useAsk() {
  const source = useSource();
  const say = useContext(SayContext);
  return useCallback(
    async <T,>(what: string, args?: unknown): Promise<T | undefined> => {
      try {
        const answer = await source.ask<T>(what, args);
        say(null);
        return answer;
      } catch (problem) {
        say(problem instanceof Error ? problem.message : String(problem));
        return undefined;
      }
    },
    [source, say]
  );
}

/** The newest answer, asked again every `everyMs`. */
export function useAnswer<T>(what: string, everyMs?: number, args?: unknown): [T | undefined, () => void] {
  const ask = useAsk();
  const [answer, setAnswer] = useState<T>();
  const [asked, setAsked] = useState(0);
  const key = JSON.stringify(args);
  useEffect(() => {
    let gone = false;
    const look = async () => {
      const next = await ask<T>(what, key ? JSON.parse(key) : undefined);
      if (!gone && next !== undefined) setAnswer(next);
    };
    void look();
    const timer = everyMs ? window.setInterval(look, everyMs) : undefined;
    return () => {
      gone = true;
      window.clearInterval(timer);
    };
  }, [ask, what, everyMs, key, asked]);
  return [answer, useCallback(() => setAsked((n) => n + 1), [])];
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Without permission, the old way still works
    const area = document.createElement("textarea");
    area.value = text;
    document.activeElement?.after(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
}

export function Small({ className, active, ...props }: React.ComponentProps<"button"> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-border px-2 text-xs text-foreground/85 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-40 [&_svg]:size-3.5",
        active && "border-primary bg-primary/15 text-foreground",
        className
      )}
      {...props}
    />
  );
}

export const CopyButton = ({ text, label = "Copy" }: { text: () => string; label?: string }) => {
  const [done, setDone] = useState(false);
  return (
    <Small
      onClick={() => {
        void copyText(text());
        setDone(true);
        window.setTimeout(() => setDone(false), 1500);
      }}
    >
      <Copy /> {done ? "Copied" : label}
    </Small>
  );
};

export const Section = ({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) => (
  <section className="border-b border-border px-3 py-3 last:border-b-0">
    <div className="mb-2 flex min-h-6 items-center justify-between gap-2">
      <h3 className="text-xs font-semibold">{title}</h3>
      {action}
    </div>
    {children}
  </section>
);

export const FactList = ({ facts }: { facts: Record<string, string | number | boolean | null> }) => (
  <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-3 gap-y-1 text-xs">
    {Object.entries(facts).map(([name, value]) => (
      <div key={name} className="contents">
        <dt className="text-muted-foreground">{name}</dt>
        <dd className="min-w-0 font-mono text-[11px] wrap-anywhere select-text">{value === true ? "yes" : value === false ? "no" : value === null ? "—" : String(value)}</dd>
      </div>
    ))}
  </dl>
);
