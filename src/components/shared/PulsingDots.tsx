import { cn } from "@/lib/utils";

interface PulsingDotsProps {
  label: string;
  animate?: boolean;
  className?: string;
}

export function PulsingDots({ label, animate = true, className }: PulsingDotsProps) {
  return (
    <div
      role="status"
      className={cn("inline-flex items-center justify-center gap-2 py-1 text-foreground/80", className)}
      aria-label={label}
    >
      {[0, 1, 2].map((dotIdx) => (
        <span
          key={dotIdx}
          className={cn(
            "block h-2 w-2 rounded-full bg-current opacity-75",
            animate && "interlude-dot-pulse"
          )}
          style={{ animationDelay: `${dotIdx * 200}ms` }}
        />
      ))}
    </div>
  );
}
