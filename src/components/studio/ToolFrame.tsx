import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, GripHorizontal, X } from "lucide-react";
import type { StudioTool } from "@/lib/studio/tools";

interface ToolFrameProps {
  tool: StudioTool;
  first: boolean;
  last: boolean;
  dragged: boolean;
  /** Something dragged would land on this side of it. */
  landing: "before" | "after" | undefined;
  onGrab: (e: React.PointerEvent<HTMLElement>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
  children: ReactNode;
}

/** The metal front of a tool, with its name and the buttons to move or remove it. */
export function ToolFrame({ tool, first, last, dragged, landing, onGrab, onMove, onRemove, children }: ToolFrameProps) {
  const { id, name, width } = tool;
  return (
    <section
      data-tool={id}
      data-dragged={dragged || undefined}
      data-landing={landing}
      aria-labelledby={`studio-${id}`}
      className="studio-tool"
      style={{ "--likes": `${width}px`, flexGrow: width } as React.CSSProperties}
    >
      <header>
        <i aria-hidden className="studio-screw" />
        <h2 id={`studio-${id}`}>{name}</h2>
        <span aria-hidden title="Drag to move" className="studio-handle" onPointerDown={onGrab}><GripHorizontal /></span>
        <div className="studio-tool-buttons">
          <button type="button" data-move="-1" aria-label={`Move ${name} back`} title="Move back" disabled={first} onClick={() => onMove(-1)}><ChevronLeft /></button>
          <button type="button" data-move="1" aria-label={`Move ${name} forward`} title="Move forward" disabled={last} onClick={() => onMove(1)}><ChevronRight /></button>
          <button type="button" aria-label={`Remove ${name}`} title="Remove" onClick={onRemove}><X /></button>
        </div>
        <i aria-hidden className="studio-screw" />
      </header>
      <div className="studio-tool-body">{children}</div>
    </section>
  );
}
