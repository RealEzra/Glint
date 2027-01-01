import { type RefObject, useEffect, useId, useRef, useState } from "react";
import { Volume1, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { createVolumeWheel } from "@/lib/volumeWheel";
import { cn } from "@/lib/utils";
import { usePlayerStore } from "@/store/playerStore";

const NOTE_MS = 1200;

/** Scrolling over the element changes the volume. True for a moment after that, to show what it is now. */
function useVolumeWheel(ref: RefObject<HTMLElement | null>): boolean {
  const [turning, setTurning] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const steps = createVolumeWheel();
    let timer = 0;
    const onWheel = (e: WheelEvent) => {
      // Pinching a trackpad arrives as Ctrl and the wheel
      if (e.ctrlKey || e.deltaY === 0) return;
      e.preventDefault();
      const by = steps(e);
      if (by === 0) return;
      const player = usePlayerStore.getState();
      player.setVolumePreview(player.volumePercent + by);
      setTurning(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setTurning(false);
        // Remembers it for unmuting, like letting go of the slider does
        const { setVolume, volumePercent } = usePlayerStore.getState();
        setVolume(volumePercent);
      }, NOTE_MS);
    };
    // React's own wheel listeners can't keep the page from scrolling
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener("wheel", onWheel);
    };
  }, [ref]);
  return turning;
}

/** Mute and the volume. Where there's no room for the slider, the button opens it instead. */
export function VolumeControl() {
  const volume = usePlayerStore((s) => s.volumePercent);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const setVolumePreview = usePlayerStore((s) => s.setVolumePreview);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const root = useRef<HTMLDivElement | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const turning = useVolumeWheel(root);

  useEffect(() => {
    if (!open) return;
    // The slider's handle can't take focus until it has been placed
    const frame = window.requestAnimationFrame(() => root.current?.querySelector<HTMLElement>("[data-volume-panel] [role='slider']")?.focus());
    const onPointerDown = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    };
    // The slider goes away on wider windows
    const wide = window.matchMedia("(min-width: 1024px)");
    const onWide = () => wide.matches && setOpen(false);
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey, true);
    wide.addEventListener("change", onWide);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey, true);
      wide.removeEventListener("change", onWide);
    };
  }, [open]);

  const Icon = volume === 0 ? VolumeX : volume < 50 ? Volume1 : Volume2;
  const icon = <Icon className="h-4 w-4 text-muted-foreground" />;
  const slider = (className?: string) => (
    <Slider
      aria-label="Volume"
      aria-valuetext={`${volume}%`}
      value={[volume]}
      max={100}
      step={1}
      onValueChange={([val]) => setVolumePreview(val)}
      onValueCommit={([val]) => setVolume(val)}
      className={className}
    />
  );

  return (
    <div
      ref={root}
      data-volume-control
      className="relative flex items-center gap-1.5 lg:w-28"
      onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
    >
      <Button title={volume === 0 ? "Unmute" : "Mute"} variant="ghost" size="icon-sm" className="hidden shrink-0 lg:inline-flex" onClick={toggleMute}>
        {icon}
      </Button>
      <Button
        ref={trigger}
        aria-label={`Volume, ${volume}%`}
        title="Volume"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        variant="ghost"
        size="icon-sm"
        className="shrink-0 lg:hidden"
        onClick={() => setOpen((v) => !v)}
      >
        {icon}
      </Button>
      {slider("hidden lg:flex")}
      {open && (
        <div
          id={panelId}
          data-volume-panel
          role="group"
          aria-label="Volume"
          className="solid-panel toast-anim absolute bottom-[calc(100%+0.75rem)] right-0 z-30 flex w-56 items-center gap-2 rounded-2xl py-2 pl-2 pr-3 shadow-xl lg:hidden"
        >
          <Button title={volume === 0 ? "Unmute" : "Mute"} variant="ghost" size="icon-sm" className="shrink-0" onClick={toggleMute}>{icon}</Button>
          {slider()}
          <span className="w-9 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{volume}%</span>
        </div>
      )}
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute bottom-full left-1/2 mb-1.5 -translate-x-1/2 rounded-md bg-foreground px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-background shadow-sm transition-opacity",
          (!turning || open) && "opacity-0"
        )}
      >
        {volume}%
      </span>
    </div>
  );
}
