import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";

/** Color pickers for the visualizer's "Custom" color mode. Renders nothing in other modes. */
export function VisualizerColorInputs({ className }: { className?: string }) {
  const visualizerOptions = useAppStore((s) => s.visualizerOptions);
  const setVisualizerOptions = useAppStore((s) => s.setVisualizerOptions);

  if (visualizerOptions.colorMode !== "custom") return null;

  return (
    <div className={cn("flex items-center gap-2", className)}>
      {visualizerOptions.customColors.map((hex, idx) => (
        <input
          key={idx}
          type="color"
          aria-label={`Visualizer color ${idx + 1}`}
          value={hex}
          onChange={(e) => {
            const next = [...visualizerOptions.customColors] as [string, string, string];
            next[idx] = e.target.value;
            setVisualizerOptions({ customColors: next });
          }}
          className="h-6 w-7 cursor-pointer rounded border border-border bg-transparent p-0"
        />
      ))}
    </div>
  );
}
