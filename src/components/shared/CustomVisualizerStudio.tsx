import { useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Layers,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  type CustomBandRange,
  type CustomLayerType,
  type CustomVisualizerLayer,
  type CustomVisualizerPreset,
  useAppStore,
} from "@/store/appStore";

const LAYER_TYPES: { id: CustomLayerType; label: string }[] = [
  { id: "bars", label: "Bars" },
  { id: "wave", label: "Wave" },
  { id: "radial", label: "Radial" },
  { id: "rings", label: "Rings" },
  { id: "particles", label: "Particles" },
  { id: "starfield", label: "Starfield" },
  { id: "grid", label: "Neon Grid" },
  { id: "orb", label: "Plasma Orb" },
];

const BAND_RANGES: { id: CustomBandRange; label: string }[] = [
  { id: "all", label: "All" },
  { id: "bass", label: "Bass" },
  { id: "mid", label: "Mid" },
  { id: "treble", label: "Treble" },
];

export function CustomVisualizerStudio() {
  const customVisualizers = useAppStore((s) => s.customVisualizers);
  const activeId = useAppStore((s) => s.activeCustomVisualizerId);
  const setActiveId = useAppStore((s) => s.setActiveCustomVisualizerId);
  const upsert = useAppStore((s) => s.upsertCustomVisualizer);
  const remove = useAppStore((s) => s.deleteCustomVisualizer);
  const importJson = useAppStore((s) => s.importCustomVisualizerJson);
  const exportJson = useAppStore((s) => s.exportCustomVisualizerJson);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const activePreset =
    customVisualizers.find((v) => v.id === activeId) ?? customVisualizers[0];

  const notify = (ok: boolean, msg: string) => {
    setFeedback({ ok, msg });
    window.setTimeout(() => setFeedback(null), 2800);
  };

  const patchPreset = (patch: Partial<CustomVisualizerPreset>) => {
    if (!activePreset) return;
    upsert({ ...activePreset, ...patch });
  };

  const patchLayer = (layerId: string, patch: Partial<CustomVisualizerLayer>) => {
    if (!activePreset) return;
    upsert({
      ...activePreset,
      layers: activePreset.layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l)),
    });
  };

  const handleAddLayer = () => {
    if (!activePreset || activePreset.layers.length >= 8) return;
    const nextLayer: CustomVisualizerLayer = {
      id: `layer-${Date.now()}`,
      type: "radial",
      enabled: true,
      bandRange: "all",
      scale: 1.0,
      speed: 1.0,
      opacity: 0.75,
      density: 28,
      offsetY: 0,
      colorIndex: (activePreset.layers.length % 3) as 0 | 1 | 2,
      mirror: true,
    };
    patchPreset({ layers: [...activePreset.layers, nextLayer] });
  };

  const handleDeleteLayer = (layerId: string) => {
    if (!activePreset || activePreset.layers.length <= 1) return;
    patchPreset({ layers: activePreset.layers.filter((l) => l.id !== layerId) });
  };

  const handleCreatePreset = () => {
    const id = `custom-${Date.now()}`;
    const preset: CustomVisualizerPreset = {
      id,
      name: `Custom Mix ${customVisualizers.length + 1}`,
      backgroundFade: 0.8,
      blendMode: "lighter",
      useAlbumColors: true,
      palette: ["#1db954", "#8b5cf6", "#0ea5e9"],
      layers: [
        {
          id: `layer-${Date.now()}-0`,
          type: "orb",
          enabled: true,
          bandRange: "bass",
          scale: 1.0,
          speed: 1.0,
          opacity: 0.8,
          density: 28,
          offsetY: 0,
          colorIndex: 0,
          mirror: false,
        },
      ],
    };
    upsert(preset);
    notify(true, `Created "${preset.name}"`);
  };

  const handleExportDownload = () => {
    if (!activePreset) return;
    const json = exportJson(activePreset.id);
    if (!json) return;
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = activePreset.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "visualizer";
    a.href = url;
    a.download = `${slug}.glint-viz.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify(true, `Exported ${slug}.glint-viz.json`);
  };

  const handleCopyJson = async () => {
    if (!activePreset) return;
    const json = exportJson(activePreset.id);
    if (!json) return;
    try {
      await navigator.clipboard.writeText(json);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      notify(false, "Clipboard copy failed.");
    }
  };

  const handleFileImport = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = importJson(String(reader.result ?? ""));
      if (res.ok && res.preset) {
        notify(true, `Imported "${res.preset.name}"`);
      } else {
        notify(false, res.error ?? "Import failed.");
      }
    };
    reader.readAsText(file);
  };

  if (!activePreset) return null;

  return (
    <div className="space-y-4 rounded-2xl border border-border/70 bg-background/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-primary" />
          <div>
            <p className="text-sm font-semibold">Custom Visualizer Studio</p>
            <p className="text-xs text-muted-foreground">
              Stack audio-reactive layers and import or export shareable JSON presets.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="outline" size="sm" className="h-7 px-2.5 text-xs" onClick={handleCreatePreset}>
            <Plus className="h-3.5 w-3.5" />
            New
          </Button>
          <Button variant="outline" size="sm" className="h-7 px-2.5 text-xs" onClick={handleExportDownload}>
            <Download className="h-3.5 w-3.5" />
            Export
          </Button>
          <Button variant="outline" size="sm" className="h-7 px-2.5 text-xs" onClick={() => void handleCopyJson()}>
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy JSON"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-7 px-2.5 text-xs"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" />
            Import File
          </Button>
          <Button
            variant={pasteOpen ? "secondary" : "ghost"}
            size="sm"
            className="h-7 px-2.5 text-xs"
            onClick={() => setPasteOpen((v) => !v)}
          >
            Paste JSON
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              handleFileImport(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {feedback && (
        <p className={cn("text-xs font-medium", feedback.ok ? "text-emerald-500" : "text-destructive")}>
          {feedback.msg}
        </p>
      )}

      {pasteOpen && (
        <div className="space-y-2 rounded-xl border border-border/70 bg-background/60 p-3">
          <textarea
            aria-label="Visualizer JSON"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            rows={4}
            placeholder='Paste exported Glint visualizer JSON here...'
            className="w-full rounded-lg border border-border bg-background/80 p-2 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setPasteOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              className="h-7 text-xs"
              onClick={() => {
                const res = importJson(pasteText);
                if (res.ok && res.preset) {
                  setPasteText("");
                  setPasteOpen(false);
                  notify(true, `Imported "${res.preset.name}"`);
                } else {
                  notify(false, res.error ?? "Invalid JSON.");
                }
              }}
            >
              Import Preset
            </Button>
          </div>
        </div>
      )}

      {/* Preset Chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        {customVisualizers.map((preset) => (
          <div
            key={preset.id}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border pl-3 pr-1.5 py-1 text-xs font-medium transition-colors",
              preset.id === activePreset.id
                ? "border-primary bg-primary/15 text-foreground"
                : "border-border/70 text-muted-foreground hover:bg-accent/50"
            )}
          >
            <button
              type="button"
              className="cursor-pointer"
              aria-pressed={preset.id === activePreset.id}
              onClick={() => setActiveId(preset.id)}
            >
              {preset.name}
            </button>
            {customVisualizers.length > 1 && (
              <button
                type="button"
                title="Delete preset"
                className="rounded-full p-0.5 text-muted-foreground hover:text-destructive cursor-pointer"
                onClick={() => remove(preset.id)}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </div>
        ))}
      </div>

      {/* Global Preset Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-border/60 bg-background/30 p-3">
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">Preset Name</p>
          <Input
            aria-label="Preset name"
            value={activePreset.name}
            onChange={(e) => patchPreset({ name: e.target.value })}
            className="h-8 text-xs"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs">
            <span className="text-muted-foreground">Trail Fade</span>
            <span className="tabular-nums font-medium">{Math.round((1 - activePreset.backgroundFade) * 100)}% trails</span>
          </div>
          <Slider aria-label="Trail Fade"
            value={[activePreset.backgroundFade]}
            min={0.1}
            max={1}
            step={0.05}
            onValueChange={([v]) => patchPreset({ backgroundFade: v })}
          />
        </div>

        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">Blend Mode</p>
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                { id: "source-over", label: "Normal" },
                { id: "lighter", label: "Glow" },
                { id: "screen", label: "Screen" },
              ] as const
            ).map((b) => (
              <button
                key={b.id}
                type="button"
                aria-pressed={activePreset.blendMode === b.id}
                onClick={() => patchPreset({ blendMode: b.id })}
                className={cn(
                  "rounded-lg border py-1 text-xs font-medium cursor-pointer",
                  activePreset.blendMode === b.id
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border/70 text-muted-foreground"
                )}
              >
                {b.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Palette Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/60 bg-background/30 px-3 py-2">
        <div className="flex items-center gap-2">
          <Switch aria-label="Use album art colors"
            checked={activePreset.useAlbumColors}
            onCheckedChange={(v) => patchPreset({ useAlbumColors: v })}
          />
          <span className="text-xs font-medium">Use Album Art Colors</span>
        </div>
        {!activePreset.useAlbumColors && (
          <div className="flex items-center gap-2">
            {activePreset.palette.map((hex, idx) => (
              <label key={idx} className="flex items-center gap-1 text-xs text-muted-foreground">
                <span>C{idx + 1}</span>
                <input
                  type="color"
                  aria-label={`Palette color ${idx + 1}`}
                  value={hex}
                  onChange={(e) => {
                    const next = [...activePreset.palette] as [string, string, string];
                    next[idx] = e.target.value;
                    patchPreset({ palette: next });
                  }}
                  className="h-6 w-7 cursor-pointer rounded border border-border bg-transparent p-0"
                />
              </label>
            ))}
          </div>
        )}
      </div>

      {/* Composable Layers */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Layers ({activePreset.layers.length}/8)
          </p>
          <Button
            variant="outline"
            size="sm"
            className="h-7 px-2.5 text-xs"
            disabled={activePreset.layers.length >= 8}
            onClick={handleAddLayer}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Layer
          </Button>
        </div>

        <div className="space-y-2">
          {activePreset.layers.map((layer, index) => (
            <div
              key={layer.id}
              className="space-y-2.5 rounded-xl border border-border/60 bg-background/35 p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Switch aria-label={`Show layer ${index + 1}`}
                    checked={layer.enabled}
                    onCheckedChange={(v) => patchLayer(layer.id, { enabled: v })}
                  />
                  <span className="text-xs font-semibold">Layer {index + 1}</span>
                  <select
                    aria-label={`Layer ${index + 1} type`}
                    value={layer.type}
                    onChange={(e) => patchLayer(layer.id, { type: e.target.value as CustomLayerType })}
                    className="h-7 rounded-lg border border-border bg-background px-2 text-xs"
                  >
                    {LAYER_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={`Layer ${index + 1} sound range`}
                    value={layer.bandRange}
                    onChange={(e) => patchLayer(layer.id, { bandRange: e.target.value as CustomBandRange })}
                    className="h-7 rounded-lg border border-border bg-background px-2 text-xs"
                  >
                    {BAND_RANGES.map((b) => (
                      <option key={b.id} value={b.id}>
                        Band: {b.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  {([0, 1, 2] as const).map((ci) => (
                    <button
                      key={ci}
                      type="button"
                      aria-label={`Use color ${ci + 1}`}
                      aria-pressed={layer.colorIndex === ci}
                      onClick={() => patchLayer(layer.id, { colorIndex: ci })}
                      className={cn(
                        "h-6 w-6 rounded-full border text-xs font-bold cursor-pointer",
                        layer.colorIndex === ci
                          ? "border-primary bg-primary/20 text-foreground"
                          : "border-border/70 text-muted-foreground"
                      )}
                    >
                      C{ci + 1}
                    </button>
                  ))}
                  {activePreset.layers.length > 1 && (
                    <Button title="Delete layer"
                      variant="ghost"
                      size="icon-sm"
                      className="h-7 w-7 rounded-full text-muted-foreground hover:text-destructive"
                      onClick={() => handleDeleteLayer(layer.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div className="space-y-1">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Scale</span>
                    <span className="tabular-nums">{layer.scale.toFixed(1)}×</span>
                  </div>
                  <Slider aria-label="Scale"
                    value={[layer.scale]}
                    min={0.3}
                    max={2.2}
                    step={0.1}
                    onValueChange={([v]) => patchLayer(layer.id, { scale: v })}
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Speed</span>
                    <span className="tabular-nums">{layer.speed.toFixed(1)}×</span>
                  </div>
                  <Slider aria-label="Speed"
                    value={[layer.speed]}
                    min={0.2}
                    max={2.4}
                    step={0.1}
                    onValueChange={([v]) => patchLayer(layer.id, { speed: v })}
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Opacity</span>
                    <span className="tabular-nums">{Math.round(layer.opacity * 100)}%</span>
                  </div>
                  <Slider aria-label="Opacity"
                    value={[layer.opacity]}
                    min={0.15}
                    max={1}
                    step={0.05}
                    onValueChange={([v]) => patchLayer(layer.id, { opacity: v })}
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Density</span>
                    <span className="tabular-nums">{layer.density}</span>
                  </div>
                  <Slider aria-label="Density"
                    value={[layer.density]}
                    min={8}
                    max={64}
                    step={2}
                    onValueChange={([v]) => patchLayer(layer.id, { density: v })}
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Y-Offset</span>
                    <span className="tabular-nums">{Math.round(layer.offsetY * 100)}%</span>
                  </div>
                  <Slider aria-label="Y-Offset"
                    value={[layer.offsetY]}
                    min={-0.35}
                    max={0.35}
                    step={0.05}
                    onValueChange={([v]) => patchLayer(layer.id, { offsetY: v })}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
