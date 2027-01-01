import { useRef } from "react";
import { cn } from "@/lib/utils";

interface LibraryTabsProps<T extends string> {
  tabs: readonly { kind: T; label: string }[];
  value: string;
  onChange: (kind: T) => void;
  label: string;
  /** The panel is `${id}-panel`, and each tab `${id}-${kind}`. */
  id: string;
  className?: string;
}

/**
 * The tabs of a library. One Tab stop: the arrow keys, Home and End move between them, and Enter or Space opens one.
 * They don't open by themselves, because each page opened is a step for the Back button.
 */
export function LibraryTabs<T extends string>({ tabs, value, onChange, label, id, className }: LibraryTabsProps<T>) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const last = tabs.length - 1;
    const to = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    listRef.current?.querySelectorAll<HTMLElement>("[role=tab]")[to]?.focus();
  };
  return (
    <div ref={listRef} role="tablist" aria-label={label} className={cn("grid rounded-lg bg-muted p-1 sm:inline-grid", className)}>
      {tabs.map((tab, index) => (
        <button
          key={tab.kind}
          type="button"
          role="tab"
          id={`${id}-${tab.kind}`}
          aria-selected={value === tab.kind}
          aria-controls={value === tab.kind ? `${id}-panel` : undefined}
          tabIndex={value === tab.kind ? 0 : -1}
          onClick={() => onChange(tab.kind)}
          onKeyDown={(e) => onKeyDown(e, index)}
          className={cn(
            "cursor-pointer rounded-md px-1 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-3 sm:text-sm",
            value === tab.kind ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
