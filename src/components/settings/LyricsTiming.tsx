import { useAppStore } from "@/store/appStore";

const STEP_MS = 100;

/** Moves the lyrics earlier or later when they don't line up with the song. */
export function LyricsTiming() {
  const offset = useAppStore((s) => s.lyricsOffsetMs);
  const setOffset = useAppStore((s) => s.setLyricsOffsetMs);
  const shown = `${offset > 0 ? "+" : offset < 0 ? "−" : ""}${(Math.abs(offset) / 1000).toFixed(1)} s`;
  const button = "h-7 min-w-7 cursor-pointer rounded-full hover:bg-accent hover:text-foreground";
  return (
    <div role="group" aria-label="Lyrics timing" className="inline-flex shrink-0 items-center rounded-full border border-border/70 bg-background/40 px-1 text-xs tabular-nums">
      <button type="button" aria-label="Show lyrics later" title="Show lyrics later" onClick={() => setOffset(offset - STEP_MS)} className={button}>−</button>
      <button type="button" aria-label={`Lyrics timing ${shown}. Reset`} title="Reset" onClick={() => setOffset(0)} className={`${button} min-w-14 ${offset === 0 ? "text-muted-foreground" : "font-semibold text-primary"}`}>{shown}</button>
      <button type="button" aria-label="Show lyrics earlier" title="Show lyrics earlier" onClick={() => setOffset(offset + STEP_MS)} className={button}>+</button>
    </div>
  );
}
