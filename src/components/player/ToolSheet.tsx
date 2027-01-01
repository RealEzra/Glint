import { Fragment, useRef } from "react";
import { type LucideIcon, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export const TOOL_GROUPS = ["Sing and play along", "This song", "Player"] as const;

export interface PlayerTool {
  label: string;
  icon: LucideIcon;
  run: () => void;
  group: (typeof TOOL_GROUPS)[number];
  /** Beside the icon, such as the minutes left. */
  text?: string;
  /** Lights up while what it does is on. */
  on?: boolean;
  /** Has a button of its own beside "More" now. */
  main?: boolean;
}

interface ToolSheetProps {
  tools: PlayerTool[];
  /** A sheet to tap instead of a small menu. */
  sheet: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Everything else the player can do, with names, because a row of icons leaves people guessing. */
export function ToolSheet({ tools, sheet, open, onOpenChange }: ToolSheetProps) {
  const next = useRef<(() => void) | null>(null);
  const anyOn = tools.some((tool) => tool.on);
  const groups = TOOL_GROUPS.map((name) => ({ name, tools: tools.filter((tool) => tool.group === name) })).filter((g) => g.tools.length > 0);
  // Wait until the button has the focus back, so what opens next can take it
  const runNext = () => {
    const run = next.current;
    next.current = null;
    if (run) window.setTimeout(run);
  };

  if (!sheet) {
    return (
      <DropdownMenu open={open} onOpenChange={onOpenChange}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className={cn("h-8 rounded-full px-2.5", anyOn && "text-primary")}>
            <MoreHorizontal className="h-4 w-4" /> More
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" className="max-h-[min(38rem,var(--radix-dropdown-menu-content-available-height))] min-w-56" onCloseAutoFocus={runNext}>
          {groups.map((group, i) => (
            <Fragment key={group.name}>
              {i > 0 && <DropdownMenuSeparator />}
              <DropdownMenuLabel>{group.name}</DropdownMenuLabel>
              {group.tools.map((tool) => (
                <DropdownMenuItem key={tool.label} className={cn(tool.on && "text-primary")} onSelect={() => (next.current = tool.run)}>
                  <tool.icon /> {tool.label}{tool.on && <span className="ml-auto pl-3 text-xs font-semibold">On</span>}
                </DropdownMenuItem>
              ))}
            </Fragment>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }
  return (
    <>
      <Button title="More" aria-haspopup="dialog" aria-expanded={open} variant="ghost" size="icon-sm" className={cn(anyOn && "text-primary")} onClick={() => onOpenChange(true)}>
        <MoreHorizontal className="h-4 w-4" />
      </Button>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md gap-3" aria-describedby={undefined} onCloseAutoFocus={runNext}>
          <DialogTitle>More</DialogTitle>
          {groups.map((group) => (
            <section key={group.name} aria-label={group.name}>
              <h3 className="px-1 pb-1 text-xs font-medium text-muted-foreground">{group.name}</h3>
              <ul className="-mx-2">
                {group.tools.map((tool) => (
                  <li key={tool.label}>
                    <button
                      type="button"
                      aria-pressed={tool.on}
                      onClick={() => {
                        next.current = tool.run;
                        onOpenChange(false);
                      }}
                      className={cn("flex w-full cursor-pointer items-center gap-4 rounded-xl px-3 py-2.5 text-left text-sm font-semibold hover:bg-accent/60", tool.on && "bg-primary/10 text-primary")}
                    >
                      <tool.icon aria-hidden className="h-5 w-5 shrink-0" />
                      <span className="min-w-0 truncate">{tool.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </DialogContent>
      </Dialog>
    </>
  );
}
