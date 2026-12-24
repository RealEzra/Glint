import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useSmartSongs } from "@/components/library/useSmartSongs";
import { SettingRow, SwitchRow } from "@/components/settings/controls";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { ADDED, LIMITS, ORDERS, PLAYED, PRESETS, type SmartRules } from "@/lib/local/smartPlaylists";

interface SmartPlaylistDialogProps {
  /** The playlist to change. Left out for a new one. */
  initial?: { name: string; rules: SmartRules };
  onSubmit: (name: string, rules: SmartRules) => void;
  onClose: () => void;
}

/** Asks which songs a smart playlist should hold. Mount it only while it's open. */
export function SmartPlaylistDialog({ initial, onSubmit, onClose }: SmartPlaylistDialogProps) {
  const [name, setName] = useState(initial?.name ?? PRESETS[0].name);
  const [rules, setRules] = useState(initial?.rules ?? PRESETS[0].rules);
  const findSongs = useSmartSongs();
  const found = useMemo(() => findSongs(rules).length, [findSongs, rules]);
  const change = (patch: Partial<SmartRules>) => setRules({ ...rules, ...patch });
  const yearsMixedUp = rules.yearFrom > 0 && rules.yearTo > 0 && rules.yearFrom > rules.yearTo;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col">
        <DialogHeader>
          <DialogTitle>{initial ? "Edit smart playlist" : "New smart playlist"}</DialogTitle>
          <DialogDescription>It fills itself with songs from your library that match all of this. Plays come from your listening history.</DialogDescription>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim() || yearsMixedUp) return;
            onSubmit(name.trim(), rules);
            onClose();
          }}
        >
          <div className="-mx-1 min-h-0 space-y-4 overflow-y-auto overflow-x-hidden px-1 py-0.5">
            {!initial && (
              <div role="group" aria-label="Start with" className="flex flex-wrap gap-1.5">
                {PRESETS.map((p) => (
                  <Button
                    key={p.name}
                    type="button"
                    size="sm"
                    variant={rules === p.rules ? "default" : "secondary"}
                    aria-pressed={rules === p.rules}
                    className="rounded-full"
                    onClick={() => {
                      // Keep a name the person typed
                      if (!name.trim() || PRESETS.some((o) => o.name === name)) setName(p.name);
                      setRules(p.rules);
                    }}
                  >
                    {p.name}
                  </Button>
                ))}
              </div>
            )}
            <SettingRow label="Name">
              <Input value={name} maxLength={100} aria-label="Name" onChange={(e) => setName(e.target.value)} className="max-w-64" />
            </SettingRow>
            <Picker label="Plays" options={PLAYED} value={rules.played} onChange={(played) => change({ played })} />
            <Picker label="Added" options={ADDED} value={rules.addedDays} onChange={(addedDays) => change({ addedDays })} />
            <SettingRow label="Artist">
              <Input value={rules.artist} maxLength={200} aria-label="Artist" placeholder="Any" onChange={(e) => change({ artist: e.target.value })} className="max-w-64" />
            </SettingRow>
            <SettingRow label="Genre">
              <Input value={rules.genre} maxLength={200} aria-label="Genre" placeholder="Any, or a few: rock, jazz" onChange={(e) => change({ genre: e.target.value })} className="max-w-64" />
            </SettingRow>
            <SettingRow label="Year" desc={yearsMixedUp ? <span role="alert" className="text-destructive">The first year is after the last one.</span> : undefined}>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <YearInput label="From year" value={rules.yearFrom} onChange={(yearFrom) => change({ yearFrom })} />
                to
                <YearInput label="To year" value={rules.yearTo} onChange={(yearTo) => change({ yearTo })} />
              </div>
            </SettingRow>
            <SwitchRow label="Only favorites" checked={rules.favorites} onChange={(favorites) => change({ favorites })} />
            <Picker label="Sort by" options={ORDERS} value={rules.order} onChange={(order) => change({ order })} />
            <Picker label="Up to" options={LIMITS} value={rules.limit} onChange={(limit) => change({ limit })} />
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-border/60 pt-3">
            <p role="status" className="mr-auto text-xs text-muted-foreground">
              {found === 0 ? "No songs match yet" : `${found.toLocaleString()} ${found === 1 ? "song" : "songs"} right now`}
            </p>
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
            <Button type="submit" size="sm" disabled={!name.trim() || yearsMixedUp}>{initial ? "Save" : "Create"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Picker<T extends string | number>({ label, options, value, onChange }: {
  label: string; options: readonly { id: T; label: string }[]; value: T; onChange: (id: T) => void;
}) {
  const shown = options.find((o) => o.id === value)?.label ?? String(value);
  return (
    <SettingRow label={label}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="sm" aria-label={`${label}: ${shown}`}>{shown} <ChevronDown /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuRadioGroup value={String(value)} onValueChange={(id) => onChange(options.find((o) => String(o.id) === id)!.id)}>
            {options.map((o) => <DropdownMenuRadioItem key={o.id} value={String(o.id)}>{o.label}</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </SettingRow>
  );
}

function YearInput({ label, value, onChange }: { label: string; value: number; onChange: (year: number) => void }) {
  const [text, setText] = useState(value ? String(value) : "");
  return (
    <Input
      aria-label={label}
      inputMode="numeric"
      placeholder="Any"
      value={text}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, "").slice(0, 4);
        setText(digits);
        // Half-typed years would empty the list
        onChange(digits.length === 4 ? Number(digits) : 0);
      }}
      className="w-20"
    />
  );
}
