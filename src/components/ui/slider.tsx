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
>(({ className, wavy = false, ...props }, ref) => (
  <SliderPrimitive.Root
    ref={ref}
    data-slot="slider-root"
    data-wavy={wavy ? "true" : "false"}
    className={cn(
      "group relative flex w-full touch-none select-none items-center cursor-pointer py-1.5",
      className
    )}
    {...props}
  >
    <SliderPrimitive.Track
      data-slot="slider-track"
      className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-secondary/80"
    >
      <SliderPrimitive.Range
        data-slot="slider-range"
        className="absolute h-full rounded-full bg-primary"
      />
    </SliderPrimitive.Track>
    <SliderPrimitive.Thumb
      data-slot="slider-thumb"
      className="block h-3.5 w-3.5 rounded-full border border-primary/50 bg-foreground shadow transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring scale-0 group-hover:scale-100 focus-visible:scale-100"
    />
  </SliderPrimitive.Root>
));
Slider.displayName = SliderPrimitive.Root.displayName;

export { Slider };
