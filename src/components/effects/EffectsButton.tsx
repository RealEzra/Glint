import { MicOff, Disc3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { startKaraoke, stopKaraoke } from "@/lib/effects/karaoke";
import { anyEffect } from "@/lib/local/effects";
import { cn } from "@/lib/utils";
import { useEffectsStore } from "@/store/effectsStore";

export const useAnyEffect = () => useEffectsStore((s) => s.held !== null || anyEffect(s.effects));

/** Opens the effects. It lights up while any of them is on. */
export function EffectsButton({ open, onClick, className }: { open: boolean; onClick: () => void; className?: string }) {
  const on = useAnyEffect();
  const label = on ? "Effects, on" : "Effects";
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      aria-expanded={open}
      data-theme-morph-trigger="true"
      data-on={on}
      className={cn("fx-button", (open || on) && "text-primary", className)}
      onClick={onClick}
    >
      <Disc3 className="h-4 w-4" />
    </Button>
  );
}

/** For narrow windows, where there's only room to say that something is on. */
export function EffectsSign(props: { open: boolean; onClick: () => void; className?: string }) {
  return useAnyEffect() ? <EffectsButton {...props} /> : null;
}

export function KaraokeButton({ className }: { className?: string }) {
  const on = useEffectsStore((s) => s.effects.lessVocals > 0);
  return (
    <Button
      variant={on ? "secondary" : "ghost"}
      size="icon-sm"
      aria-label="Karaoke: quieter vocals"
      title="Karaoke: quieter vocals. Works best with studio recordings."
      aria-pressed={on}
      className={cn(on && "text-primary", className)}
      onClick={on ? stopKaraoke : startKaraoke}
    >
      <MicOff className="h-3.5 w-3.5" />
    </Button>
  );
}
