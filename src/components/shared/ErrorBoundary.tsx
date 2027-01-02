import { Component, type ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Shown instead of the usual message. */
  fallback?: ReactNode;
  /** Tries again when this changes, such as after opening another page. */
  resetKey?: unknown;
  /** For something that covers the window: the message does too, and gets a button to close it. */
  onClose?: () => void;
  /** Tries once more by itself before it says anything. Many errors come from a moment that's over by then. */
  retries?: boolean;
  /** For the player at the bottom: one line, so the page above keeps its room. */
  bar?: boolean;
}

interface ErrorBoundaryState {
  failed: boolean;
  /** Failed, and about to try again. */
  waiting: boolean;
}

const RETRY_AFTER_MS = 1000;
/** What fails again this soon isn't over, and trying forever would flicker. */
const RETRY_AGAIN_MS = 30_000;

export const mayRetry = (lastAt: number | null, now: number) => lastAt === null || now - lastAt >= RETRY_AGAIN_MS;

/** Keeps an error in one part of Glint from taking down the rest. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { failed: false, waiting: false };
  private timer: number | undefined;
  private retriedAt: number | null = null;

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    const now = Date.now();
    if (!this.props.retries || !mayRetry(this.retriedAt, now)) return;
    this.retriedAt = now;
    this.setState({ waiting: true });
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(this.tryAgain, RETRY_AFTER_MS);
  }

  componentWillUnmount() {
    window.clearTimeout(this.timer);
  }

  private tryAgain = () => {
    window.clearTimeout(this.timer);
    this.setState({ failed: false, waiting: false });
  };

  componentDidUpdate(prev: ErrorBoundaryProps) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.tryAgain();
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    const { onClose, bar } = this.props;
    // Keeps its place, so nothing jumps when it's back
    if (this.state.waiting) return <div aria-hidden className={bar ? "relative z-20 h-20 shrink-0 border-t border-border bg-card" : "min-h-40"} />;
    if (bar) {
      return (
        <div role="alert" className="relative z-20 flex min-h-20 shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-border bg-card px-4 py-3 text-sm text-foreground">
          <p className="font-medium">Something went wrong with the player</p>
          <div className="flex gap-2">
            <Button size="sm" onClick={this.tryAgain}>Try again</Button>
            <Button variant="outline" size="sm" onClick={() => window.location.reload()}><RotateCcw /> Reload</Button>
          </div>
        </div>
      );
    }
    return (
      // Glint draws its own title bar, so this has to move the window when everything else is gone
      <div role="alert" data-tauri-drag-region className={cn("flex h-full min-h-40 w-full flex-col items-center justify-center gap-3 bg-background p-6 text-center text-foreground", onClose && "fixed inset-0 z-50")}>
        <p className="text-sm font-medium">Something went wrong here</p>
        <p className="max-w-xs text-xs text-muted-foreground">Your music and settings are safe. If trying again doesn't help, reload Glint.</p>
        <div className="flex gap-2">
          <Button size="sm" onClick={this.tryAgain}>Try again</Button>
          <Button variant="outline" size="sm" onClick={() => window.location.reload()}><RotateCcw /> Reload</Button>
          {onClose && <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>}
        </div>
      </div>
    );
  }
}

/** For what has no place of its own on the page: when it fails, it goes away and comes back once by itself. */
export const Alone = ({ children }: { children: ReactNode }) => <ErrorBoundary retries fallback={null}>{children}</ErrorBoundary>;
