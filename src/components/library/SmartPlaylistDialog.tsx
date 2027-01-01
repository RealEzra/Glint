import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useRatings } from "@/components/library/useRatings";
import { useSmartSongs } from "@/components/library/useSmartSongs";
import { SettingRow, SwitchRow } from "@/components/settings/controls";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { getCachedBpm } from "@/lib/credits/bpmCache";
import { ADDED, LIMITS, ORDERS, PLAYED, PRESETS, RATED, type SmartRules, suggestName } from "@/lib/local/smartPlaylists";

interface SmartPlaylistDialogProps {
  /** The playlist to change. Left out for a new one. */
  initial?: { name: string; rules: SmartRules };
  onSubmit: (name: string, rules: SmartRules) => void;
  onClose: () => void;
}

function hasAdvancedFilters(rules: SmartRules): boolean {
  return Boolean(
    rules.bpmFrom ||
    rules.bpmTo ||
    rules.minSeconds ||
    rules.maxSeconds ||
    rules.minPlays ||
    rules.minStars ||
    rules.excludeArtist?.trim() ||
    rules.excludeGenre?.trim()
  );
}

function countAdvancedFilters(rules: SmartRules): number {
  return [
    Boolean(rules.bpmFrom || rules.bpmTo),
    Boolean(rules.minSeconds || rules.maxSeconds),
    Boolean(rules.minPlays),
    Boolean(rules.minStars),
    Boolean(rules.excludeArtist?.trim()),
    Boolean(rules.excludeGenre?.trim()),
  ].filter(Boolean).length;
}

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

const optionalNum = (n: number) => (n > 0 ? n : undefined);
const optionalText = (s: string) => (s ? s : undefined);

/** Asks which songs a smart playlist should hold. Mount it only while it's open. */
export function SmartPlaylistDialog({ initial, onSubmit, onClose }: SmartPlaylistDialogProps) {
  // Null until the person types a name
  const [typed, setTyped] = useState(initial?.name ?? null);
  const [rules, setRules] = useState(initial?.rules ?? PRESETS[0].rules);
  const [showMore, setShowMore] = useState(() => (initial ? hasAdvancedFilters(initial.rules) : false));
  const name = typed ?? suggestName(rules);
  const findSongs = useSmartSongs();
  const rates = useRatings().size > 0;
  const matched = useMemo(() => findSongs(rules), [findSongs, rules]);
  const found = matched.length;
  const preview = useMemo(() => matched.slice(0, 5), [matched]);
  const change = (patch: Partial<SmartRules>) => setRules({ ...rules, ...patch });

  const yearsMixedUp = rules.yearFrom > 0 && rules.yearTo > 0 && rules.yearFrom > rules.yearTo;
  const bpmMixedUp = (rules.bpmFrom ?? 0) > 0 && (rules.bpmTo ?? 0) > 0 && (rules.bpmFrom ?? 0) > (rules.bpmTo ?? 0);
  const durationMixedUp = (rules.minSeconds ?? 0) > 0 && (rules.maxSeconds ?? 0) > 0 && (rules.minSeconds ?? 0) > (rules.maxSeconds ?? 0);
  const invalid = !name.trim() || yearsMixedUp || bpmMixedUp || durationMixedUp;
  const advancedCount = countAdvancedFilters(rules);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col md:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{initial ? "Edit smart playlist" : "New smart playlist"}</DialogTitle>
          <DialogDescription>It fills itself with songs from your library that match all of this. Plays come from your listening history.</DialogDescription>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (invalid) return;
            onSubmit(name.trim(), rules);
            onClose();
          }}
        >
          {/* The songs are beside the rules where there's room, so more of the rules show */}
          <div className="flex min-h-0 flex-col gap-4 md:grid md:grid-cols-[1fr_16rem] md:grid-rows-[minmax(0,1fr)] md:gap-6">
            <div className="-mx-1 min-h-0 space-y-4 overflow-y-auto overflow-x-hidden px-1 py-0.5">
              {!initial && (
                <div role="group" aria-label="Start with" className="flex flex-wrap gap-1.5">
                  {PRESETS.filter((p) => rates || p.rules.order !== "stars").map((p) => (
                    <Button
                      key={p.name}
                      type="button"
                      size="sm"
                      variant={rules === p.rules ? "default" : "secondary"}
                      aria-pressed={rules === p.rules}
                      className="rounded-full"
                      onClick={() => {
                        // Keep a name the person typed
                        if (!name.trim()) setTyped(null);
                        setRules(p.rules);
                      }}
                    >
                      {p.name}
                    </Button>
                  ))}
                </div>
              )}
              <SettingRow label="Name">
                <Input value={name} maxLength={100} aria-label="Name" onChange={(e) => setTyped(e.target.value)} className="max-w-64" />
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

              <div className="border-t border-border/50 pt-3">
                <button
                  type="button"
                  aria-expanded={showMore}
                  onClick={() => setShowMore((prev) => !prev)}
                  className="flex w-full cursor-pointer items-center gap-1.5 text-left text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  {showMore ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                  <span>More filters</span>
                  {advancedCount > 0 && (
                    <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary tabular-nums">
                      {advancedCount}
                    </span>
                  )}
                </button>
                {showMore && (
                  <div className="mt-3 space-y-4">
                    <SettingRow
                      label="BPM"
                      desc={bpmMixedUp ? <span role="alert" className="text-destructive">The minimum BPM is higher than the maximum.</span> : "Uses track tags or looked-up BPM"}
                    >
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <NumberInput label="From BPM" maxLength={3} value={rules.bpmFrom ?? 0} onChange={(v) => change({ bpmFrom: optionalNum(v) })} />
                        to
                        <NumberInput label="To BPM" maxLength={3} value={rules.bpmTo ?? 0} onChange={(v) => change({ bpmTo: optionalNum(v) })} />
                      </div>
                    </SettingRow>
                    <SettingRow
                      label="Duration (sec)"
                      desc={durationMixedUp ? <span role="alert" className="text-destructive">The minimum duration is longer than the maximum.</span> : undefined}
                    >
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <NumberInput label="Min seconds" maxLength={5} value={rules.minSeconds ?? 0} onChange={(v) => change({ minSeconds: optionalNum(v) })} />
                        to
                        <NumberInput label="Max seconds" maxLength={5} value={rules.maxSeconds ?? 0} onChange={(v) => change({ maxSeconds: optionalNum(v) })} />
                      </div>
                    </SettingRow>
                    <SettingRow label="Minimum plays">
                      <NumberInput label="Minimum plays" maxLength={5} value={rules.minPlays ?? 0} onChange={(v) => change({ minPlays: optionalNum(v) })} />
                    </SettingRow>
                    <Picker label="Rating" options={RATED} value={rules.minStars ?? 0} onChange={(v) => change({ minStars: optionalNum(v) })} />
                    <SettingRow label="Exclude artist">
                      <Input
                        value={rules.excludeArtist ?? ""}
                        maxLength={200}
                        aria-label="Exclude artist"
                        placeholder="None"
                        onChange={(e) => change({ excludeArtist: optionalText(e.target.value) })}
                        className="max-w-64"
                      />
                    </SettingRow>
                    <SettingRow label="Exclude genre">
                      <Input
                        value={rules.excludeGenre ?? ""}
                        maxLength={200}
                        aria-label="Exclude genre"
                        placeholder="None, or a few: holiday, spoken"
                        onChange={(e) => change({ excludeGenre: optionalText(e.target.value) })}
                        className="max-w-64"
                      />
                    </SettingRow>
                  </div>
                )}
              </div>
            </div>

            {preview.length > 0 && (
              <div className="shrink-0 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 md:self-start">
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                  <span>Preview</span>
                  <span className="tabular-nums">
                    {found > preview.length ? `Top ${preview.length} of ${found.toLocaleString()}` : `${found} ${found === 1 ? "song" : "songs"}`}
                  </span>
                </div>
                <ul className="space-y-1 max-md:[@media(max-height:760px)]:[&>li:nth-child(n+3)]:hidden">
                  {preview.map((track) => {
                    const bpm = track.bpm ?? getCachedBpm(track.title, track.artist)?.bpm;
                    return (
                      <li key={track.path} className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 flex-1 truncate">
                          <span className="font-medium text-foreground">{track.title}</span>
                          {track.artist && <span className="text-muted-foreground"> · {track.artist}</span>}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                          {bpm ? (
                            <span className="rounded bg-background/80 px-1.5 py-0.5 text-[10px] font-medium text-foreground/80">
                              {Math.round(bpm)} BPM
                            </span>
                          ) : null}
                          {track.durationMs > 0 && <span>{formatDuration(track.durationMs)}</span>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border/60 pt-3">
            <p role="status" className="mr-auto text-xs text-muted-foreground">
              {found === 0 ? "No songs match yet" : `${found.toLocaleString()} ${found === 1 ? "song" : "songs"} right now`}
            </p>
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
            <Button type="submit" size="sm" disabled={invalid}>{initial ? "Save" : "Create"}</Button>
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
  // A preset changes it from outside. While someone types, the box already says the same, and a half-typed year counts as 0.
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    if ((text.length === 4 ? Number(text) : 0) !== value) setText(value ? String(value) : "");
  }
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

function NumberInput({ label, value, maxLength, onChange }: {
  label: string; value: number; maxLength: number; onChange: (value: number) => void;
}) {
  return (
    <Input
      aria-label={label}
      inputMode="numeric"
      placeholder="Any"
      value={value ? String(value) : ""}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, "").slice(0, maxLength);
        onChange(digits ? Number(digits) : 0);
      }}
      className="w-20"
    />
  );
}
