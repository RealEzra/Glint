import { Disc3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { anyEffect } from "@/lib/local/effects";
import { cn } from "@/lib/utils";
import { useEffectsStore } from "@/store/effectsStore";

export const useAnyEffect = () => useEffectsStore((s) => s.held !== null || anyEffect(s.effects));

/** Opens the effects. It lights up while any of them is on. `named` also writes what it is beside the icon. */
export function EffectsButton({ open, onClick, className, named }: { open: boolean; onClick: () => void; className?: string; named?: boolean }) {
  const on = useAnyEffect();
  const label = on ? "Effects, on" : "Effects";
  return (
    <Button
      variant="ghost"
      size={named ? "sm" : "icon-sm"}
      aria-label={label}
      title={label}
      aria-expanded={open}
      data-theme-morph-trigger="true"
      data-on={on}
      className={cn("fx-button", (open || on) && "text-primary", className)}
      onClick={onClick}
    >
      <Disc3 className={named ? "h-3.5 w-3.5" : "h-4 w-4"} />{named && "Effects"}
    </Button>
  );
}

/** For narrow windows, where there's only room to say that something is on. */
export function EffectsSign(props: { open: boolean; onClick: () => void; className?: string }) {
  return useAnyEffect() ? <EffectsButton {...props} /> : null;
}
