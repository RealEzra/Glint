import { useRef, useState } from "react";
import { ChevronDown, ChevronUp, GripVertical, Play, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, formatDuration } from "@/lib/utils";
import { usePlayerStore } from "@/store/playerStore";

interface QueueListProps {
  /** Whether tracks can be moved and removed. */
  editable: boolean;
  onPlay?: () => void;
  className?: string;
}

export function QueueList({ editable, onPlay, className }: QueueListProps) {
  const queue = usePlayerStore((s) => s.queue);
  const playQueueItem = usePlayerStore((s) => s.playQueueItem);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);
  const moveInQueue = usePlayerStore((s) => s.moveInQueue);

  const listRef = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);

  // Pointer events rather than HTML5 drag and drop, which Tauri's file-drop handling blocks on Windows
  const indexAt = (clientY: number) => {
    const rows = Array.from(listRef.current?.children ?? []);
    const idx = rows.findIndex((row) => clientY < row.getBoundingClientRect().bottom);
    return idx === -1 ? rows.length - 1 : idx;
  };

  return (
    <div ref={listRef} className={cn("space-y-1.5", className)}>
      {queue.map((item, idx) => (
        <div
          key={`${item.queueUid ?? item.id}-${idx}`}
          className={cn(
            "group flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/5 px-3 py-2 hover:bg-white/10 transition-colors",
            drag?.from === idx && "opacity-50",
            drag && drag.to === idx && drag.from !== idx && "border-primary bg-primary/10"
          )}
        >
          {editable ? (
            <span
              aria-hidden
              title="Drag to reorder"
              className="-ml-1 flex h-8 w-5 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground active:cursor-grabbing"
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                setDrag({ from: idx, to: idx });
              }}
              onPointerMove={(e) => {
                if (!drag) return;
                const to = indexAt(e.clientY);
                if (to !== drag.to) setDrag({ ...drag, to });
              }}
              onPointerUp={() => {
                if (drag && drag.from !== drag.to) moveInQueue(drag.from, drag.to);
                setDrag(null);
              }}
              onPointerCancel={() => setDrag(null)}
            >
              <GripVertical className="h-4 w-4" />
            </span>
          ) : (
            <span className="w-5 text-center text-xs tabular-nums text-muted-foreground">{idx + 1}</span>
          )}
          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-muted/40">
            {item.coverUrl ? (
              <img src={item.coverUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">♪</div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <p className="truncate text-sm font-medium">{item.title}</p>
              {item.queueSource === "queue" && (
                <span className="shrink-0 rounded-full bg-primary/20 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                  Queued
                </span>
              )}
            </div>
            <p className="truncate text-xs text-foreground/70">
              {item.artist}
              {item.durationMs > 0 && ` · ${formatDuration(item.durationMs)}`}
            </p>
          </div>
          {editable && (
            <div className="flex shrink-0 flex-col">
              <button
                type="button"
                aria-label={`Move ${item.title} up`}
                disabled={idx === 0}
                onClick={() => moveInQueue(idx, idx - 1)}
                className="flex h-4 w-6 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-25 cursor-pointer"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label={`Move ${item.title} down`}
                disabled={idx === queue.length - 1}
                onClick={() => moveInQueue(idx, idx + 1)}
                className="flex h-4 w-6 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-25 cursor-pointer"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            className="h-7 w-7 shrink-0 rounded-full opacity-75 group-hover:opacity-100"
            title="Play now"
            onClick={() => {
              playQueueItem(idx);
              onPlay?.();
            }}
          >
            <Play className="h-3.5 w-3.5 fill-current" />
          </Button>
          {editable && (
            <Button
              variant="ghost"
              size="icon-sm"
              className="h-7 w-7 shrink-0 rounded-full opacity-75 group-hover:opacity-100"
              title="Remove from queue"
              onClick={() => removeFromQueue(idx)}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}
