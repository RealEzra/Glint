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
}

/** Keeps an error in one part of Glint from taking down the rest. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(prev: ErrorBoundaryProps) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    const { onClose } = this.props;
    return (
      // Glint draws its own title bar, so this has to move the window when everything else is gone
      <div role="alert" data-tauri-drag-region className={cn("flex h-full min-h-40 w-full flex-col items-center justify-center gap-3 bg-background p-6 text-center text-foreground", onClose && "fixed inset-0 z-50")}>
        <p className="text-sm font-medium">Something went wrong here</p>
        <p className="max-w-xs text-xs text-muted-foreground">Your music and settings are safe. If trying again doesn't help, reload Glint.</p>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => this.setState({ failed: false })}>Try again</Button>
          <Button variant="outline" size="sm" onClick={() => window.location.reload()}><RotateCcw /> Reload</Button>
          {onClose && <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>}
        </div>
      </div>
    );
  }
}
