import { type ReactNode, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { demoScreen } from "@/components/deskthing/CompanionLibrary";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Fills the phone's screen in the web player, over the player with its own keys and swipes. */
export function PhoneDialog({ label, title, onClose, fill, children }: { label: string; title: string; onClose: () => void; /** Takes all the room there is, and never scrolls. */ fill?: boolean; children: ReactNode }) {
  const root = useRef<HTMLDivElement | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const openedFrom = document.activeElement as HTMLElement | null;
    root.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      // The player behind this has keys of its own
      if (!root.current?.contains(e.target as Node)) e.stopPropagation();
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      close.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      openedFrom?.focus({ preventScroll: true });
    };
  }, []);

  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  return createPortal(
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      data-state="open"
      tabIndex={-1}
      onWheel={stop}
      onTouchStart={stop}
      onTouchEnd={stop}
      className={cn("inset-0 z-[71] flex flex-col bg-background pt-[var(--safe-top)] pr-[var(--safe-right)] pb-[var(--safe-bottom)] pl-[var(--safe-left)] text-foreground outline-none", demoScreen() ? "absolute" : "fixed")}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b py-2 pr-3 pl-5">
        <h2 className="text-base font-semibold">{title}</h2>
        <Button variant="ghost" size="icon" aria-label="Close" className="rounded-full" onClick={onClose}><X /></Button>
      </div>
      <div className={cn("mx-auto min-h-0 w-full flex-1", fill ? "max-w-5xl" : "max-w-xl space-y-4 overflow-y-auto overscroll-contain p-4")}>{children}</div>
    </div>,
    demoScreen() ?? document.body
  );
}
