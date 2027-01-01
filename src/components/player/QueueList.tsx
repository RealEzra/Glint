import { useMemo, useRef } from "react";
import { ChevronDown, ChevronUp, Play, Trash2 } from "lucide-react";
import { DragHandle } from "@/components/shared/DragHandle";
import { Button } from "@/components/ui/button";
import { useDragReorder } from "@/hooks/useDragReorder";
import { songKey } from "@/lib/stream/requests";
import { cn, formatDuration } from "@/lib/utils";
import { QUEUE_MESSAGE, useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";
import { useStreamStore } from "@/store/streamStore";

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
  // Spotify's queue can't be undone
  const canUndo = usePlayerStore((s) => s.localActive);
  const requests = useStreamStore((s) => s.requests);

  const requesterLookup = useMemo(() => {
    const byPath = new Map<string, string>();
    const byKey = new Map<string, string>();
    for (const r of requests) {
      if (r.state !== "waiting") continue;
      if (r.queued?.path && !byPath.has(r.queued.path)) byPath.set(r.queued.path, r.user);
      if (r.track.path && !byPath.has(r.track.path)) byPath.set(r.track.path, r.user);
      const key = songKey(r.track.title, r.track.artist);
      if (!byKey.has(key)) byKey.set(key, r.user);
    }
    return { byPath, byKey };
  }, [requests]);

  const remove = (index: number, title: string) => {
    removeFromQueue(index);
    useMessageStore.getState().show(`Removed “${title}” from up next`, {
      about: QUEUE_MESSAGE,
      undo: canUndo ? usePlayerStore.getState().undoQueueEdit : undefined,
    });
  };

  const listRef = useRef<HTMLDivElement | null>(null);
  const indexAt = (clientY: number) => {
    const rows = Array.from(listRef.current?.children ?? []);
    const idx = rows.findIndex((row) => clientY < row.getBoundingClientRect().bottom);
    return idx === -1 ? rows.length - 1 : idx;
  };
  const reorder = useDragReorder(indexAt, moveInQueue);

  return (
    <div ref={listRef} className={cn("space-y-1.5", className)}>
      {queue.map((item, idx) => {
        const requester =
          (item.queueUid ? requesterLookup.byPath.get(item.queueUid) : undefined) ??
          requesterLookup.byKey.get(item.id);
        return (
          <div
            key={`${item.queueUid ?? item.id}-${idx}`}
            className={cn(
              "group flex items-center gap-2.5 rounded-2xl border border-foreground/10 bg-foreground/5 px-3 py-2 hover:bg-foreground/10 transition-colors",
              reorder.isDragged(idx) && "opacity-50",
              reorder.isTarget(idx) && "border-primary bg-primary/10"
            )}
          >
            {editable ? (
              <DragHandle className="-ml-1" {...reorder.handleProps(idx)} />
            ) : (
              <span className="w-5 text-center text-xs tabular-nums text-muted-foreground">{idx + 1}</span>
            )}
            <button
              type="button"
              aria-label={`Play ${item.title} now`}
              onClick={() => {
                playQueueItem(idx);
                onPlay?.();
              }}
              className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
            >
              <div className="list-cover relative h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-muted/40">
                {item.coverUrl ? (
                  <img src={item.coverUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">♪</div>
                )}
                <span
                  aria-hidden
                  className="absolute inset-0 flex items-center justify-center bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
                >
                  <Play className="h-4 w-4 fill-current" />
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-sm font-medium">{item.title}</p>
                  {item.queueSource === "queue" && (
                    <span className="shrink-0 rounded-full bg-primary/20 px-1.5 py-0.5 text-xs font-semibold text-primary">
                      Queued
                    </span>
                  )}
                  {requester && (
                    <span className="shrink-0 rounded-full bg-primary/15 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                      Requested by {requester}
                    </span>
                  )}
                </div>
                <p className="truncate text-xs text-foreground/70">
                  {item.artist}
                  {item.durationMs > 0 && ` · ${formatDuration(item.durationMs)}`}
                </p>
              </div>
            </button>
            {editable && (
              <div className="flex shrink-0 items-center gap-0.5 max-w-0 overflow-hidden opacity-0 transition-all group-hover:max-w-20 group-hover:opacity-100 group-focus-within:max-w-20 group-focus-within:opacity-100 pointer-coarse:max-w-20 pointer-coarse:opacity-100">
                <div className="flex shrink-0 flex-col">
                  <button
                    type="button"
                    aria-label={`Move ${item.title} up`}
                    disabled={idx === 0}
                    onClick={() => moveInQueue(idx, idx - 1)}
                    className="flex h-4 w-6 pointer-coarse:h-6 pointer-coarse:w-9 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-25 cursor-pointer"
                  >
                    <ChevronUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${item.title} down`}
                    disabled={idx === queue.length - 1}
                    onClick={() => moveInQueue(idx, idx + 1)}
                    className="flex h-4 w-6 pointer-coarse:h-6 pointer-coarse:w-9 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-25 cursor-pointer"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="h-7 w-7 shrink-0 rounded-full"
                  title="Remove from queue"
                  onClick={() => remove(idx, item.title)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
