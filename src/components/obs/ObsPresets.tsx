import { useEffect, useState } from "react";
import { Check, Copy, Link, Monitor, MoreHorizontal, Pencil, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { NameDialog } from "@/components/library/NameDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { diffObsConfig, findObsPreset, type ObsConfig, type ObsPreset, presetInUse, sameObsConfig, summarizeObsConfig } from "@/lib/obs";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { useMessageStore } from "@/store/messageStore";

type Asking = { kind: "new" } | { kind: "rename"; preset: ObsPreset };

interface ObsPresetsProps {
  config: ObsConfig;
  linkFor: (presetId: string) => string;
  remoteLinkFor?: (presetId: string) => Promise<string | "offline" | "failed">;
}

/** Overlay looks saved under a name, such as one for each scene. */
export function ObsPresets({ config, linkFor, remoteLinkFor }: ObsPresetsProps) {
  const presets = useAppStore((s) => s.obsPresets);
  const setPresets = useAppStore((s) => s.setObsPresets);
  const setObsConfig = useAppStore((s) => s.setObsConfig);
  const show = useMessageStore((s) => s.show);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [message, setMessage] = useState("");
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [updatedPresetId, setUpdatedPresetId] = useState<string | null>(null);

  const inUseId = presetInUse(presets, config, activePresetId);
  const activePreset = presets.find((p) => p.id === inUseId) ?? null;
  const editingPreset = activePreset && !sameObsConfig(activePreset.config, config) ? activePreset : null;
  const diffs = editingPreset ? diffObsConfig(editingPreset.config, config) : [];
  const updatedPreset = updatedPresetId ? presets.find((p) => p.id === updatedPresetId) ?? null : null;

  useEffect(() => {
    setActivePresetId(inUseId);
  }, [inUseId]);

  useEffect(() => {
    if (updatedPreset && !sameObsConfig(updatedPreset.config, config)) setUpdatedPresetId(null);
  }, [updatedPreset, config]);

  const change = (id: string, patch: Partial<ObsPreset>) => setPresets(presets.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const close = () => setAsking(null);

  const replace = (preset: ObsPreset) => {
    const before = presets;
    change(preset.id, { config });
    setActivePresetId(preset.id);
    setUpdatedPresetId(preset.id);
    setMessage("");
    show(`“${preset.name}” is now the look you have`, { undo: () => setPresets(before) });
  };
  const remove = (preset: ObsPreset) => {
    const before = presets;
    setPresets(presets.filter((p) => p.id !== preset.id));
    if (activePresetId === preset.id) setActivePresetId(null);
    if (updatedPresetId === preset.id) setUpdatedPresetId(null);
    setMessage("");
    show(`Deleted “${preset.name}”`, { undo: () => setPresets(before) });
  };
  const save = (name: string) => {
    const same = findObsPreset(presets, name);
    if (same) return replace(same);
    const id = crypto.randomUUID();
    setPresets([...presets, { id, name, config }]);
    setActivePresetId(id);
    setUpdatedPresetId(null);
    setMessage(`Saved “${name}”.`);
  };
  const rename = (preset: ObsPreset, name: string) => {
    const same = findObsPreset(presets, name);
    if (same && same.id !== preset.id) return setMessage(`There's already a preset called “${same.name}”.`);
    change(preset.id, { name });
    setMessage("");
  };
  const copyLink = async (preset: ObsPreset) => {
    try {
      await navigator.clipboard.writeText(linkFor(preset.id));
      if (updatedPresetId === preset.id) setUpdatedPresetId(null);
      setMessage(`Copied the link for “${preset.name}”.`);
    } catch {
      setMessage("Couldn't copy the link. Try again.");
    }
  };
  const copyRemoteLink = async (preset: ObsPreset) => {
    if (!remoteLinkFor) return;
    const result = await remoteLinkFor(preset.id);
    if (result === "offline") return setMessage("Connect this computer to your network first.");
    if (result === "failed") return setMessage("Couldn't copy the link. Try again.");
    try {
      await navigator.clipboard.writeText(result);
      if (updatedPresetId === preset.id) setUpdatedPresetId(null);
      setMessage(`Copied the paired link for “${preset.name}”. Use it within 10 minutes.`);
    } catch {
      setMessage("Couldn't copy the link. Try again.");
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle id="setting-obs-presets" className="text-base">Presets</CardTitle>
          <Button variant="outline" size="sm" className="shrink-0" onClick={() => setAsking({ kind: "new" })}><Plus /> Save as preset</Button>
        </div>
        <CardDescription>
          Save this look to use it again. Each preset has its own link, so different scenes in OBS can look different.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {editingPreset && diffs.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2.5">
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-xs font-medium text-foreground">
                Modified from “{editingPreset.name}”
              </p>
              <div className="flex flex-wrap gap-1">
                {diffs.slice(0, 4).map((d) => (
                  <span
                    key={d.key}
                    className="inline-flex items-center rounded-md bg-background/80 px-1.5 py-0.5 text-[11px] text-muted-foreground"
                  >
                    {d.label}: <strong className="ml-1 font-medium text-foreground">{d.to}</strong>
                  </span>
                ))}
                {diffs.length > 4 && (
                  <span className="inline-flex items-center rounded-md bg-background/80 px-1.5 py-0.5 text-[11px] text-muted-foreground">
                    +{diffs.length - 4} more
                  </span>
                )}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button size="sm" onClick={() => replace(editingPreset)}>
                <Save className="h-3.5 w-3.5" /> Update preset
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setObsConfig(editingPreset.config);
                  setMessage("");
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" /> Revert
              </Button>
            </div>
          </div>
        )}

        {updatedPreset && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/40 px-3 py-2">
            <p className="text-xs text-muted-foreground">
              Updated <strong className="font-medium text-foreground">“{updatedPreset.name}”</strong>. OBS shows the changes if you added this preset's short link. Long links from earlier versions keep their look, so replace them once.
            </p>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button variant="outline" size="sm" onClick={() => void copyLink(updatedPreset)}>
                <Copy className="h-3.5 w-3.5" /> Copy link
              </Button>
              {remoteLinkFor && (
                <Button variant="ghost" size="sm" onClick={() => void copyRemoteLink(updatedPreset)}>
                  <Monitor className="h-3.5 w-3.5" /> Another PC
                </Button>
              )}
            </div>
          </div>
        )}

        {presets.length > 0 && (
          <ul className="grid gap-2 sm:grid-cols-2">
            {presets.map((preset) => {
              const inUse = sameObsConfig(preset.config, config);
              const isModified = editingPreset?.id === preset.id;
              return (
                <li
                  key={preset.id}
                  className={cn(
                    "flex items-center gap-1 rounded-xl border pr-1 transition-colors",
                    inUse
                      ? "border-primary bg-primary/15"
                      : isModified
                        ? "border-primary/50 bg-primary/5"
                        : "border-border/70"
                  )}
                >
                  <button
                    type="button"
                    aria-pressed={inUse}
                    onClick={() => {
                      setObsConfig(preset.config);
                      setActivePresetId(preset.id);
                      setUpdatedPresetId(null);
                      setMessage("");
                    }}
                    className="flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 rounded-xl px-3 py-2 text-left"
                  >
                    <span className="flex items-center gap-1.5 text-sm font-medium">
                      <span className="truncate">{preset.name}</span>
                      {inUse && <Check aria-hidden className="h-3.5 w-3.5 shrink-0 text-primary" />}
                      {isModified && (
                        <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.2 text-[10px] font-semibold text-primary">
                          Modified
                        </span>
                      )}
                    </span>
                    <span className="truncate text-[11px] text-muted-foreground">{summarizeObsConfig(preset.config)}</span>
                  </button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Copy link for ${preset.name}`}
                    title="Copy OBS link"
                    onClick={() => void copyLink(preset)}
                  >
                    <Link className="h-3.5 w-3.5" />
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`More for ${preset.name}`}><MoreHorizontal /></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => void copyLink(preset)}><Link /> Copy link</DropdownMenuItem>
                      {remoteLinkFor && (
                        <DropdownMenuItem onSelect={() => void copyRemoteLink(preset)}><Monitor /> Copy link for another computer</DropdownMenuItem>
                      )}
                      <DropdownMenuItem disabled={inUse} onSelect={() => replace(preset)}><Save /> Replace with current look</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setAsking({ kind: "rename", preset })}><Pencil /> Rename</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => remove(preset)}><Trash2 /> Delete</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              );
            })}
          </ul>
        )}
        <p role="status" className="text-xs text-muted-foreground empty:hidden">{message}</p>
      </CardContent>

      {asking?.kind === "new" && <NameDialog title="Save as preset" field="Preset name" action="Save" onSubmit={save} onClose={close} />}
      {asking?.kind === "rename" && (
        <NameDialog title="Rename preset" field="Preset name" initial={asking.preset.name} action="Rename" onSubmit={(name) => rename(asking.preset, name)} onClose={close} />
      )}
    </Card>
  );
}
