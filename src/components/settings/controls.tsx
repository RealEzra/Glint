import { createContext, useContext, type ReactNode } from "react";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

/**
 * True inside the small panel over the player. The panel shows the same settings as the Settings page,
 * just tighter, and leaves out the IDs that search jumps to.
 */
export const InPanel = createContext(false);

export interface Choice<T extends string> {
  id: T;
  label: string;
  desc?: string;
}

function RowText({ id, label, desc }: { id?: string; label: ReactNode; desc?: ReactNode }) {
  const inPanel = useContext(InPanel);
  return (
    <div className="min-w-0">
      <p id={inPanel ? undefined : id} className="text-sm font-medium">{label}</p>
      {desc && <p className="text-xs text-muted-foreground">{desc}</p>}
    </div>
  );
}

/** A setting's name with its control on the right, or underneath when it needs the room. */
export function SettingRow({ id, label, desc, stacked, children }: {
  id?: string; label: ReactNode; desc?: ReactNode; stacked?: boolean; children: ReactNode;
}) {
  return (
    <div className={stacked ? "space-y-2.5" : "flex items-center justify-between gap-4"}>
      <RowText id={id} label={label} desc={desc} />
      {children}
    </div>
  );
}

export function SwitchRow({ id, label, desc, checked, onChange, disabled }: {
  id?: string; label: string; desc?: ReactNode; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean;
}) {
  return (
    <SettingRow id={id} label={label} desc={desc}>
      <Switch aria-label={label} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </SettingRow>
  );
}

export function SliderRow({ id, label, value, shown, min, max, step, onChange }: {
  id?: string; label: string; value: number; shown: string; min: number; max: number; step: number; onChange: (value: number) => void;
}) {
  const inPanel = useContext(InPanel);
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between gap-2 text-xs">
        <span id={inPanel ? undefined : id} className="text-muted-foreground">{label}</span>
        <span className="tabular-nums">{shown}</span>
      </div>
      <Slider aria-label={label} aria-valuetext={shown} value={[value]} min={min} max={max} step={step} onValueChange={([v]) => onChange(v)} />
    </div>
  );
}

/** Two to four short options side by side. */
export function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string; options: readonly Choice<T>[]; value: T; onChange: (id: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex shrink-0 rounded-lg bg-muted p-1">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            "cursor-pointer rounded-md px-3 py-1 text-xs font-medium",
            value === o.id ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A grid of options, each with a picture when there is one. */
export function ChoiceGrid<T extends string>({ label, options, value, onChange, picture, className }: {
  label: string; options: readonly Choice<T>[]; value: T; onChange: (id: T) => void;
  picture?: (id: T) => ReactNode; className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn("grid gap-2", className)}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          title={o.desc}
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            "flex min-w-0 cursor-pointer flex-col items-center gap-1.5 rounded-xl! border p-2 text-center text-xs font-medium transition-colors",
            value === o.id
              ? "border-primary bg-primary/12 text-foreground ring-1 ring-primary/40"
              : "border-border/70 text-muted-foreground hover:bg-accent/60 hover:text-foreground"
          )}
        >
          {picture?.(o.id)}
          <span className="-mx-1.5 self-stretch truncate">{o.label}</span>
        </button>
      ))}
    </div>
  );
}
