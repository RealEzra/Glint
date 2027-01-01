import { GripVertical } from "lucide-react";
import { cn } from "@/lib/utils";

export function DragHandle({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      aria-hidden
      title="Drag to reorder"
      className={cn(
        "flex h-8 w-5 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground active:cursor-grabbing",
        className
      )}
      {...props}
    >
      <GripVertical className="h-4 w-4" />
    </span>
  );
}
