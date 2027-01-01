import { useEffect, useRef, useState, type ReactNode } from "react";

interface PlayerPanelProps {
  label: string;
  open: boolean;
  onClose: () => void;
  placement?: "bottom-right" | "top-right";
  children: ReactNode;
}

/** A panel that grows out of the player. Escape or a click elsewhere closes it, except on a button marked `data-theme-morph-trigger`. */
export function PlayerPanel({ label, open, onClose, placement = "bottom-right", children }: PlayerPanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  // Once opened, the contents stay so the closing animation has something to show
  const [used, setUsed] = useState(open);
  if (open && !used) setUsed(true);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const openedFrom = document.activeElement as HTMLElement | null;
    panelRef.current?.focus({ preventScroll: true });
    // A window opened from the panel, such as one that asks for a name, closes first
    const covered = () => document.querySelector("[role=dialog][data-state=open]:not(.ambient-shell)") !== null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || covered()) return;
      // Only this panel closes, not the player behind it
      e.preventDefault();
      onCloseRef.current();
      openedFrom?.focus({ preventScroll: true });
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.isConnected || covered() || panelRef.current?.contains(target) || target.closest("[data-theme-morph-trigger='true']")) return;
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      data-open={open ? "true" : "false"}
      data-placement={placement}
      inert={!open}
      className={`theme-morph-panel solid-panel absolute right-4 z-40 flex max-h-[78vh] w-[400px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden shadow-2xl outline-none ${
        placement === "top-right" ? "top-[calc(100%+10px)] origin-top-right" : "bottom-[calc(100%+12px)] origin-bottom-right"
      } ${open ? "pointer-events-auto" : "pointer-events-none"}`}
    >
      {used && children}
    </div>
  );
}
