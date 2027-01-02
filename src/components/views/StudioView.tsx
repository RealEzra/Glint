import { type ComponentType, memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AudioLines, Disc3, Plus, RotateCcw } from "lucide-react";
import { BarsTool } from "@/components/studio/BarsTool";
import { CompressorTool } from "@/components/studio/CompressorTool";
import { ConductTool } from "@/components/studio/ConductTool";
import { GateTool } from "@/components/studio/GateTool";
import { LoudnessTool } from "@/components/studio/LoudnessTool";
import { KeysTool } from "@/components/studio/KeysTool";
import { RemixTool } from "@/components/studio/RemixTool";
import { ScopeTool } from "@/components/studio/ScopeTool";
import { SpectrogramTool } from "@/components/studio/SpectrogramTool";
import { SpectrumTool } from "@/components/studio/SpectrumTool";
import { StereoTool } from "@/components/studio/StereoTool";
import { TapeTool } from "@/components/studio/TapeTool";
import { TempoTool } from "@/components/studio/TempoTool";
import { ToolFrame } from "@/components/studio/ToolFrame";
import { useSoundControls } from "@/components/studio/useSoundControls";
import { useGlide, useToolDrag } from "@/components/studio/useToolDrag";
import { VuTool } from "@/components/studio/VuTool";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { setListening, useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import { useReducedMotion } from "@/lib/motion";
import { isAndroidRuntime } from "@/lib/runtime";
import { runStudio } from "@/lib/studio/frames";
import { followColors } from "@/lib/studio/ink";
import { useStudioSound } from "@/lib/studio/sound";
import { useStudioStore } from "@/lib/studio/studioStore";
import { DEFAULT_RACK, moveTool, placeTool, type ToolId, TOOLS } from "@/lib/studio/tools";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

// Moving tools around doesn't have to render what's inside them
const INSIDES: Record<ToolId, ComponentType> = {
  vu: memo(VuTool),
  loudness: memo(LoudnessTool),
  spectrum: memo(SpectrumTool),
  compressor: memo(CompressorTool),
  remix: memo(RemixTool),
  keys: memo(KeysTool),
  gate: memo(GateTool),
  conduct: memo(ConductTool),
  bars: memo(BarsTool),
  tape: memo(TapeTool),
  scope: memo(ScopeTool),
  stereo: memo(StereoTool),
  tempo: memo(TempoTool),
  spectrogram: memo(SpectrogramTool),
};

export function StudioView() {
  const root = useRef<HTMLDivElement>(null);
  const rackEl = useRef<HTMLDivElement>(null);
  const rack = useStudioStore((s) => s.rack);
  const change = useStudioStore((s) => s.change);
  const covered = useAppStore((s) => s.ambientOpen);
  const soundControls = useSoundControls();
  const calm = useReducedMotion();
  const [news, setNews] = useState("");
  /** The button that moved a tool keeps the focus, so it can be pressed again. */
  const focusNext = useRef<{ id: ToolId; by: number } | null>(null);

  useEffect(() => (covered ? undefined : runStudio()), [covered]);
  useLayoutEffect(() => followColors(root.current!), []);

  const usable = TOOLS.filter((t) => (t.needs === "local" ? soundControls : t.needs === "own" ? usePlayerStore.getState().along() !== null : t.needs !== "samples" || !isAndroidRuntime()));
  const shown = rack.map((id) => usable.find((t) => t.id === id)).filter((t) => t !== undefined);
  const ids = shown.map((t) => t.id);
  const missing = usable.filter((t) => !rack.includes(t.id));
  const usual = rack.join() === DEFAULT_RACK.join();

  useGlide(rackEl, ids.join(), calm);
  useLayoutEffect(() => {
    const focus = focusNext.current;
    focusNext.current = null;
    if (!focus) return;
    const buttons = [focus.by, -focus.by].map((by) => rackEl.current?.querySelector<HTMLButtonElement>(`[data-tool="${focus.id}"] [data-move="${by}"]`));
    buttons.find((b) => b && !b.disabled)?.focus();
  }, [rack]);

  const nameOf = (id: ToolId) => TOOLS.find((t) => t.id === id)!.name;
  const { drag, start } = useToolDrag(useCallback((id: ToolId, next: ToolId, after: boolean) => {
    const { rack, change } = useStudioStore.getState();
    change({ rack: placeTool(rack, id, next, after) });
  }, []));
  const move = (id: ToolId, by: -1 | 1) => {
    focusNext.current = { id, by };
    change({ rack: moveTool(rack, ids, id, by) });
    setNews(`${nameOf(id)} is now number ${ids.indexOf(id) + by + 1} of ${ids.length}`);
  };
  const remove = (id: ToolId) => {
    change({ rack: rack.filter((t) => t !== id) });
    setNews(`${nameOf(id)} removed`);
    root.current?.querySelector<HTMLButtonElement>("[data-add]")?.focus();
  };
  const add = (id: ToolId) => {
    change({ rack: [...rack, id] });
    setNews(`${nameOf(id)} added`);
    // Once it's there
    requestAnimationFrame(() => rackEl.current?.querySelector(`[data-tool="${id}"]`)?.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" }));
  };

  return (
    <div ref={root} className="studio p-4 sm:p-6">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Studio</h1>
          <p className="text-sm text-muted-foreground">Meters and tools for what's playing. Arrange them the way you like.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {soundControls && <Button variant="outline" size="sm" onClick={() => useAppStore.getState().navigate({ type: "decks" })}><Disc3 /> Two decks</Button>}
          {(missing.length > 0 || !usual) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button data-add variant="outline" size="sm"><Plus /> Add a tool</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-2rem)]">
                {missing.map((t) => (
                  <DropdownMenuItem key={t.id} onSelect={() => add(t.id)}>
                    <Plus />
                    <span className="min-w-0"><span className="block font-medium">{t.name}</span><span className="block text-xs text-muted-foreground">{t.desc}</span></span>
                  </DropdownMenuItem>
                ))}
                {missing.length > 0 && !usual && <DropdownMenuSeparator />}
                {!usual && <DropdownMenuItem onSelect={() => useStudioStore.getState().resetRack()}><RotateCcw /> Put everything back</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </header>
      <ListenPrompt />
      <p role="status" className="sr-only">{news}</p>
      <div ref={rackEl} className="studio-rack">
        {shown.map((tool, i) => {
          const Inside = INSIDES[tool.id];
          return (
            <ToolFrame
              key={tool.id}
              tool={tool}
              first={i === 0}
              last={i === shown.length - 1}
              dragged={drag?.id === tool.id}
              landing={drag?.next === tool.id ? (drag.after ? "after" : "before") : undefined}
              onGrab={(e) => start(tool.id, e)}
              onMove={(by) => move(tool.id, by)}
              onRemove={() => remove(tool.id)}
            >
              <Inside />
            </ToolFrame>
          );
        })}
        {shown.length === 0 && <p className="w-full rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">The rack is empty. Add a tool to start.</p>}
      </div>
      {isAndroidRuntime() && (
        <p className="mt-4 text-xs text-muted-foreground">Android only gives apps a rough picture of the sound. The finer meters are in Glint for Windows, macOS and Linux.</p>
      )}
    </div>
  );
}

/** Without the sound, most meters have nothing to show. */
function ListenPrompt() {
  const deaf = useStudioSound((s) => s.hears === "nothing");
  const active = useAudioVisualizerStore((s) => s.active);
  const error = useAudioVisualizerStore((s) => s.error);
  const own = usePlayerStore((s) => s.localActive) && !isAndroidRuntime();
  const [starting, setStarting] = useState(false);
  const [settled, setSettled] = useState(false);
  // The first look at the sound takes a moment, and the prompt shouldn't flash until then
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(true), 400);
    return () => window.clearTimeout(timer);
  }, []);
  if (!settled || !deaf || (active && !error)) return null;

  const turnOn = async () => {
    // Glint's own songs can show their sound themselves, so nobody has to allow listening to everything
    if (own && usePlayerStore.getState().openSoundRack()) return;
    setStarting(true);
    await setListening(true);
    setStarting(false);
  };
  return (
    <section aria-label="Listen to the music" className="studio-prompt">
      <AudioLines aria-hidden className="h-5 w-5 shrink-0 text-primary" />
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-sm font-semibold">The meters are waiting for sound</p>
        <p className="text-xs text-muted-foreground">
          {own ? "They can show the songs that Glint plays without listening to anything else. The song may pause for a moment." : "Let Glint listen to what's playing and they come alive. Nothing is recorded or leaves this device."}
        </p>
        {error && <p role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
      </div>
      <Button size="sm" disabled={starting} onClick={() => void turnOn()}>{error ? "Try again" : own ? "Turn on meters" : "Turn on listening"}</Button>
    </section>
  );
}
