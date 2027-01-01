import { useRef, useState } from "react";
import { type LucideIcon, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export interface PlayerTool {
  label: string;
  icon: LucideIcon;
  run: () => void;
  /** Beside the icon, such as the minutes left. */
  text?: string;
  /** Lights up while what it does is on. */
  on?: boolean;
  /** Stays a button of its own on phones. */
  main?: boolean;
}

/** The tools with their names, for phones, where an icon can't show a tooltip. */
export function ToolSheet({ tools }: { tools: PlayerTool[] }) {
  const [open, setOpen] = useState(false);
  const next = useRef<(() => void) | null>(null);
  const anyOn = tools.some((tool) => tool.on);
  return (
    <>
      <Button title="More" aria-haspopup="dialog" aria-expanded={open} variant="ghost" size="icon-sm" className={cn(anyOn && "text-primary")} onClick={() => setOpen(true)}>
        <MoreHorizontal className="h-4 w-4" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-w-md gap-3"
          aria-describedby={undefined}
          onCloseAutoFocus={() => {
            // Wait until the button has the focus back, so what opens next can take it
            const run = next.current;
            next.current = null;
            if (run) window.setTimeout(run);
          }}
        >
          <DialogTitle>More</DialogTitle>
          <ul className="-mx-2">
            {tools.map((tool) => (
              <li key={tool.label}>
                <button
                  type="button"
                  aria-pressed={tool.on}
                  onClick={() => {
                    next.current = tool.run;
                    setOpen(false);
                  }}
                  className={cn("flex w-full cursor-pointer items-center gap-4 rounded-xl px-3 py-3 text-left text-sm font-semibold hover:bg-accent/60", tool.on && "bg-primary/10 text-primary")}
                >
                  <tool.icon aria-hidden className="h-5 w-5 shrink-0" />
                  <span className="min-w-0 truncate">{tool.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
