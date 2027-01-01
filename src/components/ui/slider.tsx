import * as React from "react";
import * as SliderPrimitive from "@radix-ui/react-slider";
import { cn } from "@/lib/utils";

interface SliderProps
  extends React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root> {
  wavy?: boolean;
}

const Slider = React.forwardRef<
  React.ComponentRef<typeof SliderPrimitive.Root>,
  SliderProps
>(({ className, wavy = false, style, "aria-label": label, "aria-valuetext": valueText, ...props }, ref) => {
  const min = props.min ?? 0;
  const max = props.max ?? 100;
  const current = Array.isArray(props.value)
    ? props.value[0]
    : Array.isArray(props.defaultValue)
    ? props.defaultValue[0]
    : min;
  const pct =
    max > min ? Math.max(0, Math.min(100, ((current - min) / (max - min)) * 100)) : 0;

  return (
    <SliderPrimitive.Root
      ref={ref}
      data-slot="slider-root"
      data-wavy={wavy ? "true" : "false"}
      style={{ "--slider-pct": `${pct}%`, ...style } as React.CSSProperties}
      className={cn(
        "group relative flex w-full touch-none select-none items-center cursor-pointer py-1.5",
        className
      )}
      {...props}
    >
      <SliderPrimitive.Track
        data-slot="slider-track"
        className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-foreground/20"
      >
        <SliderPrimitive.Range
          data-slot="slider-range"
          className="absolute h-full rounded-full bg-primary"
        />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        data-slot="slider-thumb"
        aria-label={label}
        aria-valuetext={valueText}
        className="block h-3.5 w-3.5 rounded-full border border-primary/50 bg-foreground shadow transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring scale-0 group-hover:scale-100 focus-visible:scale-100 pointer-coarse:scale-100"
      />
    </SliderPrimitive.Root>
  );
});
Slider.displayName = SliderPrimitive.Root.displayName;

export { Slider };
