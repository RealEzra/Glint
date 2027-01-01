import { PetPrint, usePrints } from "@/components/party/PetPrints";
import { cn } from "@/lib/utils";

interface PulsingDotsProps {
  label: string;
  animate?: boolean;
  className?: string;
  /** While nobody sings, a pet that was here can have walked through. */
  prints?: boolean;
}

export function PulsingDots({ label, animate = true, className, prints = false }: PulsingDotsProps) {
  const pet = usePrints();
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
            "block opacity-75",
            !(pet && prints) && "h-2 w-2 rounded-full bg-current",
            animate && "interlude-dot-pulse"
          )}
          style={{ animationDelay: `${dotIdx * 200}ms` }}
        >
          {pet && prints && <PetPrint pet={pet} step={dotIdx} className="h-4 w-4" />}
        </span>
      ))}
    </div>
  );
}
