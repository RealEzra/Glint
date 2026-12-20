import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface PlayPauseButtonProps {
  isPlaying: boolean;
  onClick: () => void;
  size?: "sm" | "md" | "lg";
  className?: string;
}

export function PlayPauseButton({
  isPlaying,
  onClick,
  size = "md",
  className,
}: PlayPauseButtonProps) {
  const [burstKey, setBurstKey] = useState(0);
  const prevPlayingRef = useRef(isPlaying);

  useEffect(() => {
    if (prevPlayingRef.current !== isPlaying) {
      prevPlayingRef.current = isPlaying;
      setBurstKey((k) => k + 1);
    }
  }, [isPlaying]);

  const iconClass =
    size === "lg" ? "h-6 w-6" : size === "sm" ? "h-4 w-4" : "h-4 w-4";
  const btnSizeClass =
    size === "lg" ? "h-14 w-14" : size === "sm" ? "h-8 w-8" : "h-10 w-10";

  return (
    <div className="relative inline-flex items-center justify-center">
      {burstKey > 0 && (
        <span
          key={burstKey}
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-0 rounded-full",
            isPlaying ? "play-burst-ring" : "pause-burst-ring"
          )}
        />
      )}
      <Button
        size="icon"
        data-playing={isPlaying ? "true" : "false"}
        className={cn(
          "m3-play-fab relative overflow-hidden rounded-full transition-transform duration-200 active:scale-90",
          btnSizeClass,
          className
        )}
        onClick={onClick}
        aria-label={isPlaying ? "Pause" : "Play"}
      >
        <span className="relative flex h-full w-full items-center justify-center">
          <Pause
            className={cn(
              iconClass,
              "fill-current absolute transition-all duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)]",
              isPlaying
                ? "scale-100 rotate-0 opacity-100"
                : "scale-40 -rotate-90 opacity-0"
            )}
          />
          <Play
            className={cn(
              iconClass,
              "fill-current ml-0.5 absolute transition-all duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)]",
              isPlaying
                ? "scale-40 rotate-90 opacity-0"
                : "scale-100 rotate-0 opacity-100"
            )}
          />
        </span>
      </Button>
    </div>
  );
}
