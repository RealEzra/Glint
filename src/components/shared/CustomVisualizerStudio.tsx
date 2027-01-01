import { type ReactNode, useContext, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, Copy, CopyPlus, Download, Layers, Plus, Redo2, Shuffle, Trash2, Undo2, Upload, X } from "lucide-react";
import { ChoiceGrid, InPanel, Segmented, SettingRow, SliderRow, SwitchRow, type Choice } from "@/components/settings/controls";
import { useAlbumPalette } from "@/components/shared/AmbientBackdrop";
import { BackdropVisualizerCanvas } from "@/components/shared/BackdropVisualizerCanvas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import { useReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import {
  BAND_COUNT, type BarStyle, type BlendMode, type ColorStyle, type CustomBandRange, type CustomLayerType, type CustomVisualizerLayer, type CustomVisualizerPreset,
  LAYER_KINDS, LAYER_LIMITS, LAYER_USUAL, type LayerBlend, MAX_LAYERS, MAX_REACTIONS, PRESET_LIMITS, rateToSlider, type Reaction, REACTION_SOURCES, REACTION_TARGETS, sliderToRate, SWING_SLIDER, USUAL_RATE,
} from "@/lib/visualizer/layers";
import { type Draft, newId, newLayer, surprise, TEMPLATES } from "@/lib/visualizer/templates";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

const LAYER_TYPES = (Object.keys(LAYER_KINDS) as CustomLayerType[]).map((id) => ({ id, label: LAYER_KINDS[id].label }));
const SOURCES = Object.entries(REACTION_SOURCES).map(([id, label]) => ({ id: id as Reaction["source"], label }));
const TARGETS = Object.entries(REACTION_TARGETS).map(([id, label]) => ({ id: id as Reaction["target"], label }));
const BAND_RANGES: Choice<CustomBandRange>[] = [
  { id: "all", label: "All" },
  { id: "bass", label: "Bass" },
  { id: "mid", label: "Mids" },
  { id: "treble", label: "Treble" },
  { id: "custom", label: "Your own" },
];
const BAR_STYLES: Choice<BarStyle>[] = [
  { id: "plain", label: "Plain" },
  { id: "bars", label: "Glow" },
  { id: "segmented", label: "LED" },
  { id: "mirror", label: "Mirror" },
  { id: "dots", label: "Dots" },
  { id: "wave", label: "Curve" },
];
const COLOR_STYLES: Choice<ColorStyle>[] = [
  { id: "mix", label: "Blend all three" },
  { id: "single", label: "Only this color" },
  { id: "rainbow", label: "Rainbow" },
];
const BLENDS: Choice<BlendMode>[] = [
  { id: "source-over", label: "Normal" },
  { id: "lighter", label: "Glow" },
  { id: "screen", label: "Screen" },
];
const LAYER_BLENDS: Choice<LayerBlend | "same">[] = [{ id: "same", label: "Same as the rest" }, ...BLENDS, { id: "cut", label: "Cut out" }];

const PARTS = [
  { id: "look", label: "Look" },
  { id: "place", label: "Place" },
  { id: "sound", label: "Sound" },
  { id: "reactions", label: "Reactions" },
] as const;
type Part = (typeof PARTS)[number]["id"];

const percent = (v: number) => `${Math.round(v * 100)}%`;
const times = (v: number) => `${v.toFixed(2).replace(/0$/, "")}×`;
const degrees = (v: number) => `${Math.round(v)}°`;

function Select<T extends string>({ label, options, value, onChange, className }: { label: string; options: readonly Choice<T>[]; value: T; onChange: (id: T) => void; className?: string }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} className={cn("h-8 min-w-0 cursor-pointer rounded-lg border border-border bg-background px-2 text-xs", className)}>
      {options.map((o) => (
        <option key={o.id} value={o.id}>{o.label}</option>
      ))}
    </select>
  );
}

function ColorInput({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  return (
    <input type="color" aria-label={label} title={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-7 w-8 cursor-pointer rounded border border-border bg-transparent p-0" />
  );
}

const Sliders = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">{children}</div>;

interface Snapshot {
  list: CustomVisualizerPreset[];
  activeId: string;
}

/** Undo and redo for everything in the studio. Dragging a slider counts as one step. */
function useHistory() {
  const past = useRef<Snapshot[]>([]);
  const future = useRef<Snapshot[]>([]);
  const last = useRef({ what: "", at: 0 });
  const [, refresh] = useState(0);
  const now = (): Snapshot => {
    const { customVisualizers: list, activeCustomVisualizerId: activeId } = useAppStore.getState();
    return { list, activeId };
  };
  const go = (from: Snapshot[], to: Snapshot[]) => {
    const snapshot = from.pop();
    if (!snapshot) return;
    to.push(now());
    last.current.what = "";
    useAppStore.getState().setCustomVisualizers(snapshot.list, snapshot.activeId);
    refresh((n) => n + 1);
  };
  return {
    /** Call before a change. */
    remember: (what = "") => {
      const at = Date.now();
      const same = what !== "" && what === last.current.what && at - last.current.at < 800;
      last.current = { what, at };
      if (same) return;
      past.current = [...past.current.slice(-49), now()];
      future.current = [];
      refresh((n) => n + 1);
    },
    undo: past.current.length ? () => go(past.current, future.current) : null,
    redo: future.current.length ? () => go(future.current, past.current) : null,
  };
}

function Preview() {
  const reducedMotion = useReducedMotion();
  const coverUrl = usePlayerStore((s) => s.track?.coverUrl);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const listening = useAudioVisualizerStore((s) => s.active);
  const palette = useAlbumPalette(coverUrl);
  if (reducedMotion) return <p className="text-xs text-muted-foreground">The preview is off, because this device or Glint is set to show less motion.</p>;
  return (
    <div className="space-y-1.5">
      <div role="img" aria-label="Preview of your visualizer" className="relative aspect-video w-full overflow-hidden rounded-xl border border-border/60 bg-neutral-950">
        <BackdropVisualizerCanvas effect="custom" palette={palette} isPlaying={isPlaying} sample />
      </div>
      {!listening && <p className="text-xs text-muted-foreground">This is a made-up beat. Turn on <b>React to the music</b> to see it with your song.</p>}
    </div>
  );
}

export function CustomVisualizerStudio() {
  const inPanel = useContext(InPanel);
  const visualizers = useAppStore((s) => s.customVisualizers);
  const activeId = useAppStore((s) => s.activeCustomVisualizerId);
  const setActiveId = useAppStore((s) => s.setActiveCustomVisualizerId);
  const upsert = useAppStore((s) => s.upsertCustomVisualizer);
  const remove = useAppStore((s) => s.deleteCustomVisualizer);
  const importJson = useAppStore((s) => s.importCustomVisualizerJson);
  const exportJson = useAppStore((s) => s.exportCustomVisualizerJson);
  const { remember, undo, redo } = useHistory();

  const fileInput = useRef<HTMLInputElement | null>(null);
  const surprised = useRef<CustomVisualizerPreset | null>(null);
  const [open, setOpen] = useState<"new" | "paste" | null>(null);
  const [pasted, setPasted] = useState("");
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [openLayer, setOpenLayer] = useState<string | null>(null);
  const [part, setPart] = useState<Part>("look");

  const preset = visualizers.find((v) => v.id === activeId) ?? visualizers[0];
  if (!preset) return null;
  const { layers } = preset;

  const say = (ok: boolean, text: string) => {
    setMessage({ ok, text });
    window.setTimeout(() => setMessage(null), 2800);
  };
  const change = (patch: Partial<CustomVisualizerPreset>, what = "") => {
    remember(what);
    upsert({ ...preset, ...patch });
  };
  const changeLayer = (id: string, patch: Partial<CustomVisualizerLayer>) =>
    change({ layers: layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }, `${id}:${Object.keys(patch)}`);
  const add = (made: Draft) => {
    remember();
    const created = { ...made, id: newId("custom") };
    upsert(created);
    setOpenLayer(null);
    setOpen(null);
    return created;
  };
  const surpriseMe = () => {
    // Trying again replaces the last surprise, unless it was changed
    if (surprised.current === preset) {
      remember();
      surprised.current = { ...surprise(), id: preset.id };
      upsert(surprised.current);
    } else surprised.current = add(surprise());
  };
  const move = (index: number, by: number) => {
    const next = [...layers];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    change({ layers: next });
  };
  const insert = (layer: CustomVisualizerLayer, at: number) => {
    change({ layers: [...layers.slice(0, at), layer, ...layers.slice(at)] });
    setOpenLayer(layer.id);
  };
  const read = (text: string) => {
    remember();
    const result = importJson(text);
    if (result.ok && result.preset) {
      say(true, `Added "${result.preset.name}"`);
      setPasted("");
      setOpen(null);
    } else say(false, result.error ?? "This isn't a Glint visualizer.");
  };
  const save = () => {
    const json = exportJson(preset.id);
    if (!json) return;
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${preset.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "visualizer"}.glint-viz.json`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(exportJson(preset.id) ?? "");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      say(false, "Glint couldn't copy it. Try Save file instead.");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-1.5">
        {visualizers.map((v) => (
          <div key={v.id} className={cn("inline-flex max-w-full items-center gap-1 rounded-full border py-1 pl-3 pr-1.5 text-xs font-medium", v.id === preset.id ? "border-primary bg-primary/15" : "border-border/70 text-muted-foreground hover:bg-accent/50")}>
            <button type="button" className="min-w-0 cursor-pointer truncate" aria-pressed={v.id === preset.id} onClick={() => setActiveId(v.id)}>{v.name || "Untitled"}</button>
            {visualizers.length > 1 && (
              <button type="button" aria-label={`Delete ${v.name}`} title="Delete" className="cursor-pointer rounded-full p-0.5 text-muted-foreground hover:text-destructive" onClick={() => { remember(); remove(v.id); say(true, `Deleted "${v.name}". Undo brings it back.`); }}>
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant={open === "new" ? "secondary" : "outline"} aria-expanded={open === "new"} onClick={() => setOpen(open === "new" ? null : "new")}><Plus /> New</Button>
        <Button size="sm" variant="outline" onClick={surpriseMe}><Shuffle /> Surprise me</Button>
        <Button size="sm" variant="outline" onClick={() => add({ ...preset, name: `${preset.name} copy`.slice(0, 40) })}><CopyPlus /> Duplicate</Button>
        <Button size="icon-sm" variant="ghost" title="Undo" aria-label="Undo" disabled={!undo} onClick={() => undo?.()}><Undo2 /></Button>
        <Button size="icon-sm" variant="ghost" title="Redo" aria-label="Redo" disabled={!redo} onClick={() => redo?.()}><Redo2 /></Button>
      </div>

      {open === "new" && (
        <div role="group" aria-label="Start from" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {TEMPLATES.map((t) => (
            <button key={t.name} type="button" onClick={() => add(t.make())} className="cursor-pointer rounded-xl! border border-border/70 p-2.5 text-left hover:bg-accent/60">
              <span className="block text-xs font-medium">{t.name}</span>
              <span className="block text-xs text-muted-foreground">{t.desc}</span>
            </button>
          ))}
        </div>
      )}
      {message && <p role="status" className={cn("text-xs font-medium", message.ok ? "text-emerald-500" : "text-destructive")}>{message.text}</p>}

      {!inPanel && <Preview />}

      <SettingRow label="Name">
        <Input aria-label="Name" value={preset.name} maxLength={40} onChange={(e) => change({ name: e.target.value }, "name")} className="h-8 max-w-56 text-xs" />
      </SettingRow>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-sm font-medium"><Layers className="h-4 w-4 text-primary" /> Layers <span className="text-xs text-muted-foreground">{layers.length} of {MAX_LAYERS}</span></p>
          <Button variant="outline" size="sm" disabled={layers.length >= MAX_LAYERS} onClick={() => insert(newLayer({ colorIndex: (layers.length % 3) as 0 | 1 | 2, mirror: true }), layers.length)}><Plus /> Add layer</Button>
        </div>
        {layers.map((layer, index) => {
          const isOpen = openLayer === layer.id;
          return (
            <div key={layer.id} className={cn("rounded-xl border", isOpen ? "border-primary/50" : "border-border/60")}>
              <div className="flex items-center gap-2 p-2">
                <Switch aria-label={`Show layer ${index + 1}`} checked={layer.enabled} onCheckedChange={(enabled) => changeLayer(layer.id, { enabled })} />
                <button type="button" aria-expanded={isOpen} onClick={() => setOpenLayer(isOpen ? null : layer.id)} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1 text-left text-xs font-medium">
                  <span className={cn("truncate", !layer.enabled && "text-muted-foreground")}>{index + 1}. {LAYER_KINDS[layer.type]?.label ?? layer.type}</span>
                  {!!layer.reactions?.length && <span className="hidden shrink-0 text-muted-foreground sm:inline">{layer.reactions.length === 1 ? "1 reaction" : `${layer.reactions.length} reactions`}</span>}
                  <ChevronDown aria-hidden className={cn("ml-auto h-4 w-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
                </button>
                <div className="flex shrink-0">
                  <Button variant="ghost" size="icon-sm" title="Move back" aria-label={`Move layer ${index + 1} back`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp /></Button>
                  <Button variant="ghost" size="icon-sm" title="Move forward" aria-label={`Move layer ${index + 1} forward`} disabled={index === layers.length - 1} onClick={() => move(index, 1)}><ArrowDown /></Button>
                  <Button variant="ghost" size="icon-sm" title="Duplicate" aria-label={`Duplicate layer ${index + 1}`} disabled={layers.length >= MAX_LAYERS} onClick={() => insert({ ...layer, id: newId("layer") }, index + 1)}><CopyPlus /></Button>
                  <Button variant="ghost" size="icon-sm" title="Delete" aria-label={`Delete layer ${index + 1}`} disabled={layers.length === 1} onClick={() => change({ layers: layers.filter((l) => l.id !== layer.id) })}><Trash2 /></Button>
                </div>
              </div>
              {isOpen && (
                <div className="space-y-4 border-t border-border/60 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Segmented label="Part of the layer" options={PARTS} value={part} onChange={setPart} />
                    <Select label="Kind of layer" options={LAYER_TYPES} value={layer.type} onChange={(type) => changeLayer(layer.id, { type })} />
                  </div>
                  <LayerPart part={part} layer={layer} palette={preset.useAlbumColors ? null : preset.palette} set={(patch) => changeLayer(layer.id, patch)} />
                </div>
              )}
            </div>
          );
        })}
        <p className="text-xs text-muted-foreground">Lower layers in the list are drawn on top.</p>
      </div>

      <div className="space-y-4 border-t border-border/60 pt-4">
        <p className="text-sm font-medium">Whole visualizer</p>
        <Sliders>
          <SliderRow label="Trails" value={Math.round((1 - preset.backgroundFade) * 100)} shown={percent(1 - preset.backgroundFade)} min={0} max={95} step={5} onChange={(v) => change({ backgroundFade: Math.round(100 - v) / 100 }, "fade")} />
          <SliderRow label="Glow" value={preset.bloom ?? 0} shown={percent(preset.bloom ?? 0)} min={PRESET_LIMITS.bloom[0]} max={PRESET_LIMITS.bloom[1]} step={0.05} onChange={(bloom) => change({ bloom }, "bloom")} />
          {preset.backgroundFade < 0.98 && (
            <>
              <SliderRow label="Trails zoom" value={preset.zoom ?? 0} shown={percent(preset.zoom ?? 0)} min={PRESET_LIMITS.zoom[0]} max={PRESET_LIMITS.zoom[1]} step={0.05} onChange={(zoom) => change({ zoom }, "zoom")} />
              <SliderRow label="Trails twist" value={preset.twist ?? 0} shown={percent(preset.twist ?? 0)} min={PRESET_LIMITS.twist[0]} max={PRESET_LIMITS.twist[1]} step={0.05} onChange={(twist) => change({ twist }, "twist")} />
            </>
          )}
        </Sliders>
        <SettingRow label="How layers mix">
          <Segmented label="How layers mix" options={BLENDS} value={preset.blendMode} onChange={(blendMode) => change({ blendMode })} />
        </SettingRow>
        <SwitchRow label="Follow the visualizer colors" desc="Uses the colors chosen below, such as the cover's. Turn it off to pick three for this visualizer." checked={preset.useAlbumColors} onChange={(useAlbumColors) => change({ useAlbumColors })} />
        {!preset.useAlbumColors && (
          <div className="flex gap-2">
            {preset.palette.map((hex, i) => (
              <ColorInput key={i} label={`Color ${i + 1}`} value={hex} onChange={(next) => change({ palette: preset.palette.map((c, at) => (at === i ? next : c)) as [string, string, string] }, `palette${i}`)} />
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2 border-t border-border/60 pt-4">
        <p className="text-sm font-medium">Share</p>
        <div className="flex flex-wrap gap-1.5">
          <Button variant="outline" size="sm" onClick={save}><Download /> Save file</Button>
          <Button variant="outline" size="sm" onClick={() => void copy()}>{copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy as text"}</Button>
          <Button variant="outline" size="sm" onClick={() => fileInput.current?.click()}><Upload /> Open file</Button>
          <Button variant={open === "paste" ? "secondary" : "outline"} size="sm" aria-expanded={open === "paste"} onClick={() => setOpen(open === "paste" ? null : "paste")}>Paste text</Button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            void e.target.files?.[0]?.text().then(read, () => say(false, "Glint couldn't open this file."));
            e.target.value = "";
          }}
        />
        {open === "paste" && (
          <div className="space-y-2">
            <textarea aria-label="Visualizer text" value={pasted} onChange={(e) => setPasted(e.target.value)} rows={4} placeholder="Paste a visualizer someone copied from Glint" className="w-full rounded-lg border border-border bg-background/80 p-2 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-primary" />
            <Button size="sm" disabled={!pasted.trim()} onClick={() => read(pasted)}>Add</Button>
          </div>
        )}
      </div>
    </div>
  );
}

/** One of the parts of a layer that can be changed. */
function LayerPart({ part, layer: l, palette, set }: { part: Part; layer: CustomVisualizerLayer; palette: string[] | null; set: (patch: Partial<CustomVisualizerLayer>) => void }) {
  const kind = LAYER_KINDS[l.type];
  /** A slider for one of the optional numbers. */
  const slider = (key: keyof typeof LAYER_LIMITS, label: string, shown: (v: number) => string, step: number) => {
    const value = l[key] ?? LAYER_USUAL[key];
    return <SliderRow label={label} value={value} shown={shown(value)} min={LAYER_LIMITS[key][0]} max={LAYER_LIMITS[key][1]} step={step} onChange={(v) => set({ [key]: v })} />;
  };

  if (part === "place") {
    return (
      <Sliders>
        {slider("offsetX", "Left and right", percent, 0.01)}
        <SliderRow label="Up and down" value={l.offsetY} shown={percent(l.offsetY)} min={-0.4} max={0.4} step={0.01} onChange={(offsetY) => set({ offsetY })} />
        {slider("size", "Size", times, 0.05)}
        {slider("rotation", "Rotation", degrees, 5)}
        {slider("spin", "Spin", (v) => `${degrees(v)}/s`, 1)}
        {slider("copies", "Copies in a circle", String, 1)}
      </Sliders>
    );
  }

  if (part === "sound") {
    return (
      <>
        <ChoiceGrid label="Listens to" options={BAND_RANGES} value={l.bandRange} onChange={(bandRange) => set({ bandRange })} className="grid-cols-3 sm:grid-cols-5" />
        <Sliders>
          {l.bandRange === "custom" && (
            <>
              {slider("bandFrom", "From, low to high", (v) => `${v + 1} of ${BAND_COUNT}`, 1)}
              {slider("bandTo", "To", (v) => `${v + 1} of ${BAND_COUNT}`, 1)}
            </>
          )}
          {slider("sensitivity", "Sensitivity", percent, 0.05)}
          {slider("smoothing", "Smoothing", percent, 0.05)}
          {slider("gate", "Ignore quiet sounds", percent, 0.05)}
        </Sliders>
      </>
    );
  }

  if (part === "reactions") {
    const reactions = l.reactions ?? [];
    const setReaction = (index: number, patch: Partial<Reaction>) => set({ reactions: reactions.map((r, i) => (i === index ? { ...r, ...patch } : r)) });
    return (
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">Choose what in the music changes this layer. Below 0% it works the other way around.</p>
        {reactions.map((r, i) => (
          <div key={i} className="space-y-3 rounded-lg border border-border/60 p-2.5">
            <div className="flex items-center gap-2 text-xs">
              <Select label={`Reaction ${i + 1}: when`} options={SOURCES} value={r.source} onChange={(source) => setReaction(i, { source })} className="flex-1" />
              <span className="shrink-0 text-muted-foreground">changes</span>
              <Select label={`Reaction ${i + 1}: what`} options={TARGETS} value={r.target} onChange={(target) => setReaction(i, { target })} className="flex-1" />
              <Button variant="ghost" size="icon-sm" title="Remove" aria-label={`Remove reaction ${i + 1}`} onClick={() => set({ reactions: reactions.filter((_, at) => at !== i) })}><X /></Button>
            </div>
            <div className={cn("grid gap-4", r.source === "time" && "grid-cols-2")}>
              <SliderRow label="Amount" value={r.amount} shown={percent(r.amount)} min={-1} max={1} step={0.05} onChange={(amount) => setReaction(i, { amount })} />
              {r.source === "time" && <SliderRow label="One swing takes" value={rateToSlider(r.rate ?? USUAL_RATE)} shown={`${(1 / (r.rate ?? USUAL_RATE)).toFixed(1)} s`} {...SWING_SLIDER} onChange={(v) => setReaction(i, { rate: sliderToRate(v) })} />}
            </div>
          </div>
        ))}
        <Button variant="outline" size="sm" disabled={reactions.length >= MAX_REACTIONS} onClick={() => set({ reactions: [...reactions, { source: "beat", target: "size", amount: 0.3 }] })}><Plus /> Add reaction</Button>
      </div>
    );
  }

  const colorStyle = l.colorStyle ?? LAYER_USUAL.colorStyle;
  return (
    <>
      <p className="text-xs text-muted-foreground">{kind?.desc}</p>
      {l.type === "bars" && <ChoiceGrid label="Bar style" options={BAR_STYLES} value={l.style ?? LAYER_USUAL.style} onChange={(style) => set({ style })} className="grid-cols-3 sm:grid-cols-6" />}
      <Sliders>
        <SliderRow label="Movement" value={l.scale} shown={times(l.scale)} min={0.2} max={2.5} step={0.1} onChange={(scale) => set({ scale })} />
        <SliderRow label="Speed" value={l.speed} shown={times(l.speed)} min={0.2} max={2.5} step={0.1} onChange={(speed) => set({ speed })} />
        <SliderRow label="Opacity" value={l.opacity} shown={percent(l.opacity)} min={0.1} max={1} step={0.05} onChange={(opacity) => set({ opacity })} />
        <SliderRow label={kind?.density ?? "Density"} value={l.density} shown={String(l.density)} min={6} max={64} step={1} onChange={(density) => set({ density })} />
        {kind?.lines && slider("thickness", "Line thickness", times, 0.1)}
        {kind?.sides && slider("sides", "Sides", (v) => (v >= 12 ? "Circle" : String(v)), 1)}
      </Sliders>
      {kind?.mirror && <SwitchRow label="Mirror" checked={l.mirror} onChange={(mirror) => set({ mirror })} />}
      {l.type === "bars" && !["plain", "wave"].includes(l.style ?? LAYER_USUAL.style) && <SwitchRow label="Hold peaks" checked={l.peaks ?? LAYER_USUAL.peaks} onChange={(peaks) => set({ peaks })} />}
      <div className="flex flex-wrap items-center gap-2">
        <Select label="Coloring" options={COLOR_STYLES} value={colorStyle} onChange={(style) => set({ colorStyle: style })} />
        {colorStyle !== "rainbow" && (
          <>
            {([0, 1, 2] as const).map((i) => (
              <button
                key={i}
                type="button"
                aria-label={`Color ${i + 1}`}
                aria-pressed={!l.color && l.colorIndex === i}
                onClick={() => set({ colorIndex: i, color: undefined })}
                style={palette ? { backgroundColor: palette[i] } : undefined}
                className={cn("h-7 w-7 cursor-pointer rounded-full! border text-xs font-medium", !l.color && l.colorIndex === i ? "border-primary ring-2 ring-primary/50" : "border-border/70 text-muted-foreground")}
              >
                {!palette && i + 1}
              </button>
            ))}
            <span className={cn("rounded-md", l.color && "ring-2 ring-primary/50")}><ColorInput label="Its own color" value={l.color ?? "#ffffff"} onChange={(color) => set({ color })} /></span>
          </>
        )}
        <Select label="How this layer mixes" options={LAYER_BLENDS} value={l.blend ?? "same"} onChange={(blend) => set({ blend: blend === "same" ? undefined : blend })} />
      </div>
    </>
  );
}
