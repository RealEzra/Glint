import { ChevronRight } from "lucide-react";

/** Keeps options most people won't need out of the way until they're opened. */
export function MoreOptions({ id, label, children }: { id?: string; label: string; children: React.ReactNode }) {
  return (
    <details className="group/more rounded-2xl border border-border/60">
      <summary id={id} className="flex cursor-pointer list-none items-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="h-4 w-4 text-muted-foreground transition-transform group-open/more:rotate-90" />
        {label}
      </summary>
      <div className="space-y-4 px-4 pb-4 pt-2">{children}</div>
    </details>
  );
}
