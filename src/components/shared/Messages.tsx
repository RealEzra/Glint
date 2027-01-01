import { useEffect, useRef, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { AlertCircle, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isMainWindow, isMiniWindow } from "@/lib/runtime";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { useLibraryStore } from "@/store/libraryStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

const SHOWN_MS = 7000;
const ERROR_SHOWN_MS = 12_000;
/** The widget has no player of its own, so the main window tells it what went wrong. */
const PLAYBACK_ERROR = "glint-playback-error";

/** Turns errors from the stores into messages, so every screen shows them. */
function useErrorMessages() {
  const showError = useMessageStore((s) => s.showError);
  const actionError = usePlayerStore((s) => s.actionError);
  useEffect(() => {
    if (!actionError) return;
    showError(actionError);
    if (isMainWindow()) emit(PLAYBACK_ERROR, actionError).catch(() => {});
    // Taken over by the message, so the same error can come up again later
    usePlayerStore.getState().clearActionError();
  }, [actionError, showError]);

  useEffect(() => {
    if (!isMiniWindow()) return;
    const pending = listen<string>(PLAYBACK_ERROR, (e) => showError(e.payload));
    return () => void pending.then((stop) => stop()).catch(() => {});
  }, [showError]);

  // The library page has its own place for these, but favorites and queues can be saved from anywhere
  const libraryError = useLibraryStore((s) => s.error);
  useEffect(() => {
    const { ambientOpen, route } = useAppStore.getState();
    if (libraryError && (ambientOpen || route.type !== "library")) showError(libraryError);
  }, [libraryError, showError]);
}

/** Says what just happened, over every page and the Ambient player. Goes away by itself unless it's in use. */
export function Messages() {
  useErrorMessages();
  const message = useMessageStore((s) => s.message);
  const dismiss = useMessageStore((s) => s.dismiss);
  const ambientOpen = useAppStore((s) => s.ambientOpen);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  /** Where the focus was before it came here. */
  const cameFrom = useRef<HTMLElement | null>(null);
  const box = useRef<HTMLDivElement | null>(null);

  // A box that is replaced or gone never says that the pointer and focus left it
  useEffect(() => {
    setHovered(false);
    setFocused(false);
  }, [message?.id]);

  useEffect(() => {
    if (!message) return;
    if (hovered || focused) return;
    const timer = window.setTimeout(() => dismiss(), message.error ? ERROR_SHOWN_MS : SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [message, hovered, focused, dismiss]);

  const close = () => {
    if (box.current?.contains(document.activeElement)) cameFrom.current?.focus();
    dismiss();
  };

  const inPlayer = isMiniWindow() ? "bottom-1" : ambientOpen ? "bottom-[calc(1rem+var(--safe-bottom))]" : null;
  return (
    <div
      data-messages
      className={cn(
        "pointer-events-none fixed inset-x-0 z-[70] flex justify-center pl-[calc(0.75rem+var(--safe-left))] pr-[calc(0.75rem+var(--safe-right))]",
        // Above the player bar, the tabs on phones and the on-screen keyboard
        inPlayer ?? "bottom-[max(8.5rem+var(--safe-bottom),0.75rem+var(--keyboard-inset,0px))] md:bottom-[max(6.5rem+var(--safe-bottom),0.75rem+var(--keyboard-inset,0px))]"
      )}
    >
      {/* Always there, because screen readers only notice changes inside it. Dialogs hide everything without aria-live. */}
      <div role="status" aria-live="polite" aria-atomic="true" className="min-w-0 max-w-lg">
        {message && (
          <div
            key={message.id}
            ref={box}
            // A finger never leaves again, so the message would stay
            onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(true)}
            onPointerLeave={() => setHovered(false)}
            onFocus={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) cameFrom.current = e.relatedTarget as HTMLElement | null;
              setFocused(true);
            }}
            onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFocused(false)}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.preventDefault();
              close();
            }}
            className={cn(
              "toast-anim pointer-events-auto flex items-center gap-2 rounded-2xl border bg-popover py-1.5 pl-4 pr-1.5 text-sm text-popover-foreground shadow-xl",
              message.error && "border-destructive/60"
            )}
          >
            {message.error && <AlertCircle aria-hidden className="h-4 w-4 shrink-0 text-destructive" />}
            <span className="line-clamp-3 min-w-0 break-words py-1">{message.text}</span>
            {message.undo && (
              <Button
                variant="ghost"
                size="sm"
                className="shrink-0 rounded-full text-primary"
                onClick={() => {
                  message.undo?.();
                  close();
                }}
              >
                <Undo2 /> Undo
              </Button>
            )}
            <Button variant="ghost" size="icon-sm" className="shrink-0 rounded-full" aria-label="Dismiss" onClick={close}><X /></Button>
          </div>
        )}
      </div>
    </div>
  );
}
