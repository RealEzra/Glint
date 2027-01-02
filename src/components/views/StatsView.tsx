import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Calendar,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Disc3,
  Download,
  Flame,
  FolderPlus,
  Gauge,
  Grid3X3,
  Headphones,
  History,
  ListChecks,
  ListPlus,
  Loader2,
  Music,
  Play,
  Radio,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trash2,
  TrendingUp,
  Users,
} from "lucide-react";
import { eveningTracks, replayEvening } from "@/components/foryou/Evenings";
import { tintStyle } from "@/components/foryou/tint";
import { Segmented } from "@/components/settings/controls";
import { PlayMenu } from "@/components/views/PlayMenu";
import { YearReviewDialog } from "@/components/shared/YearReviewDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useCellKeys } from "@/hooks/useCellKeys";
import { useToday } from "@/hooks/useToday";
import { allowOnPhone } from "@/lib/android/phone";
import { getCachedBpm } from "@/lib/credits/bpmCache";
import { longestSitting } from "@/lib/history/evenings";
import {
  dayToText,
  describeRange,
  filterRecordsForRange,
  type MetricDelta,
  rangeDays,
  type StatsRange,
  type StatsSort,
  statsFor,
  summarizeArtist,
  textToDay,
  type TopTrackStat,
  type TrackMetadataLookup,
} from "@/lib/history/statsRange";
import { drawReceipt, type ReceiptData, receiptText } from "@/lib/history/receipt";
import { formatHour, type ListeningRecord, playedMs } from "@/lib/history/types";
import { CARD_HEIGHT, CARD_WIDTH, type Covers, drawRangeCard, loadCovers, type RangeCardData } from "@/lib/history/yearCards";
import { everyTrack } from "@/lib/local/hiddenCopies";
import { TrackFinder } from "@/lib/local/playlists";
import type { LocalTrack } from "@/lib/local/types";
import { revealSoon } from "@/lib/revealSetting";
import { canPlayLocal, isAndroidRuntime } from "@/lib/runtime";
import { canShareImages, saveFile, shareImage } from "@/lib/saveFile";
import { historyLeftIn, useBackupFolder } from "@/lib/backup/backupFolder";
import { startBackupsOver } from "@/lib/backup/ownBackups";
import { useAppStore } from "@/store/appStore";
import { useExtrasStore } from "@/store/extrasStore";
import { useLibraryStore } from "@/store/libraryStore";
import { nameSongs, useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";
import { useServerStore } from "@/store/serverStore";
import { useAskedWindow } from "@/store/windowStore";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const NO_COVERS: Covers = new Map();
const SOURCE_COLORS = [
  "var(--primary)",
  "#8b5cf6",
  "#10b981",
  "#f59e0b",
  "#f43f5e",
  "#06b6d4",
  "#64748b",
] as const;
const LENGTH_BUCKET_COLORS = ["#06b6d4", "var(--primary)", "#8b5cf6"] as const;

function makeTrackId(title: string, artist: string): string {
  return `${title.toLowerCase().trim()}::${artist.toLowerCase().trim()}`;
}

function formatSharePct(share: number): number {
  if (!Number.isFinite(share) || share <= 0) return 0;
  return Math.round(share > 1 ? share : share * 100);
}

function formatTrackLength(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function formatTotalTime(totalMinutes: number): string {
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

function formatDurationMs(ms: number): string {
  const mins = Math.round(ms / 60_000);
  if (mins < 1) return "<1m";
  return formatTotalTime(mins);
}

function formatRelativeTime(ts: number): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

function formatShortDate(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function csvCell(value: string | number | undefined): string {
  const text = value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function buildCsv(records: readonly ListeningRecord[]): string {
  const header = ["playedAt", "isoTime", "trackId", "name", "artist", "album", "source", "genre", "durationMs", "listenedMs"].join(",");
  const rows = records.map((r) =>
    [
      r.playedAt,
      new Date(r.playedAt).toISOString(),
      r.trackId,
      r.name,
      r.artist,
      r.album ?? "",
      r.source ?? "",
      r.genre ?? "",
      r.durationMs,
      r.listenedMs ?? r.durationMs,
    ]
      .map(csvCell)
      .join(",")
  );
  return [header, ...rows].join("\n");
}

const RANGES = [
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "year", label: "This year" },
  { id: "all", label: "All time" },
  { id: "custom", label: "Custom" },
] as const;

const TREND_METRICS = [
  { id: "minutes", label: "Minutes" },
  { id: "plays", label: "Plays" },
] as const;

const RHYTHM_MODES = [
  { id: "heatmap", label: "7×24" },
  { id: "calendar", label: "Calendar" },
  { id: "bars", label: "Bars" },
] as const;

const LEADERBOARD_TABS = [
  { id: "songs", label: "Top songs" },
  { id: "artists", label: "Top artists" },
  { id: "albums", label: "Top albums" },
] as const;

const SORT_OPTIONS = [
  { id: "plays", label: "Plays" },
  { id: "ms", label: "Time" },
] as const;

/** Kept until Glint closes. */
let lastRange: StatsRange = { kind: "all" };

function RangePicker({ range, today, onPick }: { range: StatsRange; today: number; onPick: (range: StatsRange) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="max-w-full overflow-x-auto rounded-lg">
        <Segmented
          label="Time range"
          options={RANGES}
          value={range.kind}
          onChange={(kind) => {
            if (kind !== "custom") return onPick({ kind });
            const { from, to } = rangeDays(range, today);
            onPick({ kind, from: from ?? today - 29, to });
          }}
        />
      </div>
      {range.kind === "custom" && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <DayInput label="From" day={range.from} today={today} onChange={(from) => onPick({ ...range, from })} />
          <DayInput label="To" day={range.to} today={today} onChange={(to) => onPick({ ...range, to })} />
        </div>
      )}
    </div>
  );
}

function DayInput({ label, day, today, onChange }: { label: string; day: number; today: number; onChange: (day: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="flex items-center gap-1.5">
      {label}
      <Input
        type="date"
        className="h-8 w-36 text-xs dark:[color-scheme:dark]"
        value={draft ?? dayToText(day)}
        max={dayToText(today)}
        placeholder="YYYY-MM-DD"
        onChange={(e) => {
          setDraft(e.target.value);
          const picked = textToDay(e.target.value);
          if (picked !== null) onChange(Math.min(picked, today));
        }}
        onBlur={() => setDraft(null)}
      />
    </label>
  );
}

function DeltaBadge({ delta }: { delta?: MetricDelta | null }) {
  if (!delta || delta.percent === null) return null;
  const positive = delta.percent >= 0;
  const Icon = positive ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={
        positive
          ? "inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-emerald-700 dark:text-emerald-400"
          : "inline-flex items-center gap-0.5 rounded-full bg-rose-500/15 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-rose-600 dark:text-rose-400"
      }
      title={`vs previous period (${delta.previous.toLocaleString()})`}
    >
      <Icon className="h-3 w-3" />
      {positive ? `+${delta.percent}%` : `${delta.percent}%`}
    </span>
  );
}

const SHARE_LOOKS = [
  { id: "card", label: "Snapshot" },
  { id: "receipt", label: "Receipt" },
] as const;

function RangeShareDialog({ data, receipt, onClose }: { data: RangeCardData; receipt: Omit<ReceiptData, "at">; onClose: () => void }) {
  const [look, setLook] = useState<"card" | "receipt">("card");
  const [openedAt] = useState(Date.now);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [covers, setCovers] = useState<Covers>(NO_COVERS);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; failed?: boolean } | null>(null);
  const [canShare] = useState(canShareImages);

  useEffect(() => {
    let active = true;
    void loadCovers(data.topSongs).then((loaded) => active && setCovers(loaded));
    return () => {
      active = false;
    };
  }, [data.topSongs]);

  useEffect(() => {
    if (!canvas.current) return;
    if (look === "receipt") drawReceipt(canvas.current, { ...receipt, at: openedAt });
    else drawRangeCard(canvas.current, data, covers);
  }, [data, covers, look, receipt, openedAt]);

  const slug = data.rangeLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "stats";

  const withImage = async (use: (name: string, image: Blob) => Promise<string | null>, failed: string) => {
    setStatus(null);
    setBusy(true);
    try {
      const image = await new Promise<Blob | null>((resolve) => canvas.current?.toBlob(resolve, "image/png"));
      if (!image) throw new Error("The picture couldn't be made.");
      const done = await use(`glint-${look === "receipt" ? "receipt-" : ""}${slug}.png`, image);
      if (done) setStatus({ text: done });
    } catch (err) {
      console.warn("Range card failed:", err);
      setStatus({ text: failed, failed: true });
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    withImage(async (name, image) => ((await saveFile(name, image)) ? "Picture saved." : null), "The picture wasn't saved. Try another folder.");

  const share = () =>
    withImage(async (name, image) => {
      await shareImage(name, image);
      return null;
    }, "Sharing didn't work. Save the picture instead.");

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[92vh] w-[calc(100%-2rem)] max-w-md flex-col overflow-y-auto rounded-xl p-5 sm:p-6">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>Share stats: {data.rangeLabel}</DialogTitle>
          <DialogDescription>Generated locally on this device. Nothing is uploaded.</DialogDescription>
        </DialogHeader>
        <div className="self-center">
          <Segmented
            label="Kind of picture"
            options={SHARE_LOOKS}
            value={look}
            onChange={(next) => {
              setLook(next);
              setStatus(null);
            }}
          />
        </div>
        {/* A receipt can be long, so it scrolls instead of getting too small to read */}
        <div className={look === "receipt" ? "max-h-[58vh] shrink-0 overflow-y-auto rounded-2xl" : "contents"} {...(look === "receipt" && { tabIndex: 0, role: "group", "aria-label": "Receipt" })}>
          <canvas
            ref={canvas}
            width={CARD_WIDTH}
            height={CARD_HEIGHT}
            role="img"
            aria-label={look === "receipt" ? receiptText(receipt) : `Listening snapshot for ${data.rangeLabel}`}
            className={look === "receipt" ? "block w-full" : "mx-auto block max-h-[60vh] max-w-full rounded-2xl"}
          />
        </div>
        <div className="flex items-center justify-end gap-2">
          {canShare && (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void share()}>
              <Share2 className="h-3.5 w-3.5" /> Share
            </Button>
          )}
          <Button size="sm" disabled={busy} onClick={() => void save()}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Save image
          </Button>
        </div>
        <p role="status" className={status?.failed ? "text-sm text-destructive" : "text-sm text-muted-foreground empty:hidden"}>
          {status?.text}
        </p>
      </DialogContent>
    </Dialog>
  );
}

function ArtistDrilldownDialog({
  artistName,
  history,
  finder,
  onPlay,
  onQueueNext,
  onClose,
}: {
  artistName: string;
  history: readonly ListeningRecord[];
  finder: TrackFinder<LocalTrack>;
  onPlay: (track: LocalTrack) => void;
  onQueueNext: (track: LocalTrack) => void;
  onClose: () => void;
}) {
  const summary = useMemo(() => summarizeArtist(history, artistName), [history, artistName]);
  const recentMonths = summary.byMonth.slice(-12);
  const maxMonthPlays = Math.max(1, ...recentMonths.map((m) => m.plays));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[88vh] w-[calc(100%-2rem)] max-w-xl flex-col overflow-y-auto rounded-xl p-5 sm:p-6">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle className="text-xl">{summary.artist}</DialogTitle>
          <DialogDescription>
            {summary.firstPlayedAt
              ? `First heard ${formatShortDate(summary.firstPlayedAt)}${summary.lastPlayedAt ? ` · Last played ${formatRelativeTime(summary.lastPlayedAt)}` : ""}`
              : "All-time artist breakdown"}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            { label: "Total time", value: formatTotalTime(summary.totalMinutes) },
            { label: "Plays", value: summary.totalPlays.toLocaleString() },
            { label: "Unique songs", value: summary.uniqueTracks.toLocaleString() },
            {
              label: "Completion",
              value: summary.completionRate !== null ? `${Math.round(summary.completionRate * 100)}%` : "—",
            },
          ].map((item) => (
            <div key={item.label} className="rounded-xl border border-border/60 bg-background/40 p-3">
              <p className="text-[11px] font-medium text-muted-foreground">{item.label}</p>
              <p className="mt-1 text-lg font-bold tabular-nums">{item.value}</p>
            </div>
          ))}
        </div>

        {recentMonths.length > 1 && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Monthly activity</p>
            <div className="flex h-20 items-end gap-1.5 rounded-xl border border-border/50 bg-background/30 px-3 py-2.5">
              {recentMonths.map((m) => (
                <div
                  key={m.month}
                  className="flex flex-1 flex-col items-center justify-end h-full gap-1"
                  title={`${m.label}: ${m.plays} plays (${m.minutes}m)`}
                >
                  <div className="w-full flex-1 flex items-end">
                    <div
                      className="w-full rounded-t-sm bg-primary/80"
                      style={{ height: `${Math.max(10, Math.round((m.plays / maxMonthPlays) * 100))}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-muted-foreground truncate max-w-full">{m.label.split(" ")[0]}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Top songs</p>
          <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
            {summary.topTracks.slice(0, 15).map((t, i) => {
              const matched = finder.findSong(t.name, t.artist, t.durationMs);
              return (
                <div
                  key={`${t.trackId}-${i}`}
                  className="group flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-accent/50 transition-colors"
                >
                  <span className="w-5 text-xs font-semibold text-muted-foreground tabular-nums">{i + 1}</span>
                  <div className="h-8 w-8 shrink-0 overflow-hidden rounded-md bg-muted/50 flex items-center justify-center">
                    {t.albumArt ? (
                      <img src={t.albumArt} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <Disc3 className="h-3.5 w-3.5 opacity-50" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{t.name}</p>
                    {t.album && <p className="truncate text-xs text-muted-foreground">{t.album}</p>}
                  </div>
                  {matched && (
                    <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        aria-label={`Play ${t.name}`}
                        title="Play now"
                        onClick={() => onPlay(matched)}
                      >
                        <Play className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        aria-label={`Queue ${t.name} next`}
                        title="Queue next"
                        onClick={() => onQueueNext(matched)}
                      >
                        <ListPlus className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                  <div className="text-right shrink-0">
                    <span className="block text-xs font-semibold text-primary tabular-nums">{t.plays}×</span>
                    <span className="block text-[11px] text-muted-foreground tabular-nums">
                      {Math.max(1, Math.round(t.ms / 60_000))}m
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DayHourHeatmap({
  matrix,
  msMatrix,
}: {
  matrix: number[][];
  msMatrix: number[][];
}) {
  const [active, setActive] = useState<{ day: number; hour: number } | null>(null);
  const maxCell = useMemo(() => {
    let m = 1;
    for (let d = 0; d < 7; d++) {
      for (let h = 0; h < 24; h++) {
        if (matrix[d][h] > m) m = matrix[d][h];
      }
    }
    return m;
  }, [matrix]);

  const keys = useCellKeys(7 * 24, 1, 24);

  const activePlays = active ? matrix[active.day][active.hour] : 0;
  const activeMins = active ? Math.round(msMatrix[active.day][active.hour] / 60_000) : 0;

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Plays by weekday and hour" className="overflow-x-auto pb-1" {...keys.cells}>
        <div className="min-w-[460px] space-y-1">
          <div className="grid grid-cols-[2.25rem_repeat(24,minmax(0,1fr))] gap-1 items-center">
            <span />
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} className="text-[10px] text-center text-muted-foreground tabular-nums">
                {h % 6 === 0 ? (h === 0 ? "12a" : h === 12 ? "12p" : h < 12 ? `${h}a` : `${h - 12}p`) : ""}
              </span>
            ))}
          </div>
          {DAY_LABELS.map((dayLabel, dayIdx) => (
            <div key={dayLabel} className="grid grid-cols-[2.25rem_repeat(24,minmax(0,1fr))] gap-1 items-center">
              <span className="text-[11px] font-medium text-muted-foreground">{dayLabel}</span>
              {matrix[dayIdx].map((count, hour) => {
                const intensity = count === 0 ? 0 : Math.max(0.18, count / maxCell);
                const isSelected = active?.day === dayIdx && active?.hour === hour;
                return (
                  <button
                    key={hour}
                    type="button"
                    data-cell={dayIdx * 24 + hour}
                    tabIndex={keys.tabIndex(dayIdx * 24 + hour)}
                    aria-label={`${dayLabel} ${formatHour(hour)}: ${count} plays`}
                    onMouseEnter={() => setActive({ day: dayIdx, hour })}
                    onFocus={() => setActive({ day: dayIdx, hour })}
                    onMouseLeave={() => setActive(null)}
                    onBlur={() => setActive(null)}
                    className={`aspect-square w-full rounded-[4px] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      isSelected ? "scale-115 ring-1 ring-foreground/50" : ""
                    }`}
                    style={{
                      backgroundColor: count > 0 ? "var(--primary)" : "var(--muted)",
                      opacity: count > 0 ? intensity : 0.35,
                    }}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="tabular-nums min-h-[1rem]">
          {active
            ? `${DAY_LABELS[active.day]} · ${formatHour(active.hour)} — ${activePlays} ${activePlays === 1 ? "play" : "plays"} (${activeMins}m)`
            : "Point at a square for details, or use the arrow keys."}
        </span>
        <div className="flex items-center gap-1.5">
          <span>Less</span>
          {[0.12, 0.3, 0.55, 0.8, 1].map((op, i) => (
            <span
              key={i}
              className="h-2.5 w-2.5 rounded-[3px]"
              style={{ backgroundColor: i === 0 ? "var(--muted)" : "var(--primary)", opacity: i === 0 ? 0.45 : op }}
            />
          ))}
          <span>More</span>
        </div>
      </div>
    </div>
  );
}

function CalendarHeatmap({
  calendarDays,
  endDay,
}: {
  calendarDays: Array<{ day: number; plays: number; minutes: number }>;
  endDay: number;
}) {
  const [hovered, setHovered] = useState<{ day: number; plays: number; minutes: number } | null>(null);

  const { weeks, maxPlays } = useMemo(() => {
    const map = new Map<number, { plays: number; minutes: number }>();
    let max = 1;
    for (const d of calendarDays) {
      map.set(d.day, { plays: d.plays, minutes: d.minutes });
      if (d.plays > max) max = d.plays;
    }
    // 26 weeks (~6 months) on narrow or 52 weeks scrollable; show 52 full weeks ending on endDay's week
    const endDow = new Date(endDay * 86_400_000).getUTCDay();
    const totalWeeks = 52;
    const gridEnd = endDay + (6 - endDow);
    const gridStart = gridEnd - totalWeeks * 7 + 1;
    const cols: Array<Array<{ day: number; plays: number; minutes: number; future: boolean }>> = [];
    for (let w = 0; w < totalWeeks; w++) {
      const col: Array<{ day: number; plays: number; minutes: number; future: boolean }> = [];
      for (let d = 0; d < 7; d++) {
        const day = gridStart + w * 7 + d;
        const entry = map.get(day);
        col.push({
          day,
          plays: entry?.plays ?? 0,
          minutes: entry?.minutes ?? 0,
          future: day > endDay,
        });
      }
      cols.push(col);
    }
    return { weeks: cols, maxPlays: max };
  }, [calendarDays, endDay]);

  // The days after today have no cell. The keyboard starts at today, which is the end that matters.
  const firstDay = weeks[0][0].day;
  const keys = useCellKeys(endDay - firstDay + 1, 7, 1, endDay - firstDay);

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Plays each day of the last 52 weeks" className="overflow-x-auto pb-1" {...keys.cells}>
        <div className="inline-flex gap-1 min-w-full">
          {weeks.map((week, wi) => (
            <div key={wi} className="flex flex-1 flex-col gap-1 min-w-[10px]">
              {week.map((cell) => {
                if (cell.future) return <div key={cell.day} className="aspect-square w-full" />;
                const intensity = cell.plays === 0 ? 0 : Math.max(0.22, cell.plays / maxPlays);
                return (
                  <button
                    key={cell.day}
                    type="button"
                    data-cell={cell.day - firstDay}
                    tabIndex={keys.tabIndex(cell.day - firstDay)}
                    aria-label={`${dayToText(cell.day)}: ${cell.plays} plays`}
                    onMouseEnter={() => setHovered({ day: cell.day, plays: cell.plays, minutes: cell.minutes })}
                    onFocus={() => setHovered({ day: cell.day, plays: cell.plays, minutes: cell.minutes })}
                    onMouseLeave={() => setHovered(null)}
                    onBlur={() => setHovered(null)}
                    className="aspect-square w-full rounded-[3px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    style={{
                      backgroundColor: cell.plays > 0 ? "var(--primary)" : "var(--muted)",
                      opacity: cell.plays > 0 ? intensity : 0.35,
                    }}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="tabular-nums min-h-[1rem]">
          {hovered
            ? `${new Date(hovered.day * 86_400_000).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })} — ${hovered.plays} ${hovered.plays === 1 ? "play" : "plays"} (${hovered.minutes}m)`
            : "Last 52 weeks. Point at a day for details, or use the arrow keys."}
        </span>
      </div>
    </div>
  );
}

const PAGE = "mx-auto max-w-5xl space-y-6 p-4 sm:p-6";

function Title() {
  return (
    <div>
      <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Stats</h1>
      <p className="text-sm text-muted-foreground">
        What you play, in Glint and in the apps it follows. Kept only on this device.
      </p>
    </div>
  );
}

function HistoryError() {
  const historyError = useExtrasStore((s) => s.historyError);
  if (!historyError) return null;
  return (
    <p role="alert" className="text-sm text-amber-700 dark:text-amber-500">
      Glint couldn't read or save your listening history. Check that this device has free space, then restart Glint.
    </p>
  );
}

/** Goes to the switches for each app. */
function CountedAppsButton() {
  const navigate = useAppStore((s) => s.navigate);
  const leftOut = useExtrasStore((s) => s.leftOutPlays.length);
  return (
    <Button
      variant="ghost"
      size="sm"
      className="text-muted-foreground"
      onClick={() => {
        navigate({ type: "settings", tab: "sharing" });
        revealSoon("setting-counted-apps", { block: "start" });
      }}
    >
      <ListChecks className="h-3.5 w-3.5" />
      Apps that count{leftOut > 0 && ` (${leftOut.toLocaleString()} ${leftOut === 1 ? "play" : "plays"} left out)`}
    </Button>
  );
}

export function StatsView() {
  return useExtrasStore((s) => s.listeningHistory.length > 0) ? <Stats /> : <NoPlays />;
}

/** What this page will show, for someone who hasn't played anything yet. */
function NoPlays() {
  const navigate = useAppStore((s) => s.navigate);
  const hasSongs = useLibraryStore((s) => s.tracks.length > 0);
  const needsAccess = usePlayerStore((s) => s.androidNeedsPermission);
  const leftOut = useExtrasStore((s) => s.leftOutPlays.length > 0);
  return (
    <div className={PAGE}>
      <Title />
      <HistoryError />
      <section className="fy-card space-y-5 p-6 sm:p-9" style={tintStyle(null, "blue")}>
        <BarChart3 aria-hidden className="h-9 w-9" />
        <div className="space-y-2">
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Play a few songs first</h2>
          <p className="max-w-xl text-sm opacity-90 sm:text-base">
            Then you'll see your top songs and artists here, when you listen, and how many days in a row. Songs you play in other apps, such as Spotify, count too while Glint is open.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          {canPlayLocal() ? (
            <button type="button" className="fy-button fy-button-big" onClick={() => navigate({ type: "library" })}>
              {hasSongs ? <><Play className="fill-current" /> Play from your library</> : <><FolderPlus /> Add music</>}
            </button>
          ) : (
            <button type="button" className="fy-button fy-button-big" onClick={() => navigate({ type: "home" })}>Go to Home</button>
          )}
          {isAndroidRuntime() && needsAccess && (
            <button type="button" className="fy-button-soft" onClick={() => void allowOnPhone("notifications")}>Count songs from other apps</button>
          )}
          <button
            type="button"
            className="fy-button-soft"
            onClick={() => {
              navigate({ type: "settings", tab: "sharing" });
              revealSoon("setting-import-history");
            }}
          >
            Add your Spotify history
          </button>
        </div>
      </section>
      {leftOut && <div className="flex justify-end"><CountedAppsButton /></div>}
    </div>
  );
}

function Stats() {
  const history = useExtrasStore((s) => s.listeningHistory);
  const clearStats = useExtrasStore((s) => s.clearStats);
  const libraryTracks = useLibraryStore(everyTrack);
  const serverKey = useServerStore((s) => s.server?.key ?? null);
  const playLocalTracks = usePlayerStore((s) => s.playLocalTracks);
  const queueLocalTracks = usePlayerStore((s) => s.queueLocalTracks);

  const [confirmClear, setConfirmClear] = useState(false);
  const backupFolder = useBackupFolder((s) => s.state?.folder);
  const [reviewOpen, setReviewOpen] = useState(false);
  useAskedWindow({ year: () => setReviewOpen(true) });
  const [shareOpen, setShareOpen] = useState(false);
  const [selectedArtist, setSelectedArtist] = useState<string | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  const [trendMetric, setTrendMetric] = useState<"minutes" | "plays">("minutes");
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);
  const [rhythmMode, setRhythmMode] = useState<"heatmap" | "calendar" | "bars">("heatmap");
  const [leaderboardTab, setLeaderboardTab] = useState<"songs" | "artists" | "albums">("songs");
  const [sortBy, setSortBy] = useState<StatsSort>("plays");
  const [showAllLeaders, setShowAllLeaders] = useState(false);
  const [showAllRecent, setShowAllRecent] = useState(false);

  const chartRef = useRef<HTMLDivElement | null>(null);
  const [chartW, setChartW] = useState(560);
  useEffect(() => {
    if (!chartRef.current) return;
    const observer = new ResizeObserver(([entry]) => setChartW(Math.max(200, Math.floor(entry.contentRect.width))));
    observer.observe(chartRef.current);
    return () => observer.disconnect();
  }, []);

  const today = useToday();
  const [range, setRange] = useState(lastRange);
  const pickRange = (next: StatsRange) => {
    lastRange = next;
    setRange(next);
    setHoveredTrendIdx(null);
  };

  const libraryTrackMeta = useMemo(() => {
    const map = new Map<string, TrackMetadataLookup>();
    for (const t of libraryTracks) {
      const id = makeTrackId(t.title, t.artist);
      const existing = map.get(id);
      const genre = existing?.genre ?? (t.genre?.trim() || undefined);
      const year = existing?.year ?? (typeof t.year === "number" && t.year > 0 ? t.year : undefined);
      const bpm = existing?.bpm ?? (typeof t.bpm === "number" && t.bpm > 0 ? t.bpm : undefined);
      const key = existing?.key ?? (t.key?.trim() || undefined);
      const { album, albumArtist } = existing?.albumArtist ? existing : t;
      if (genre || year || bpm || key || albumArtist) {
        map.set(id, { album, albumArtist, genre, year, bpm, key });
      }
    }
    return map;
  }, [libraryTracks]);

  const trackLookup = useMemo(() => {
    // Songs come up over and over, so each one is only looked up once
    const known = new Map<string, TrackMetadataLookup | undefined>();
    const find = (record: ListeningRecord) => {
      const fromLib = libraryTrackMeta.get(record.trackId) ?? libraryTrackMeta.get(makeTrackId(record.name, record.artist));
      const cached = getCachedBpm(record.name, record.artist);
      const genre = fromLib?.genre;
      const year = fromLib?.year;
      const bpm = fromLib?.bpm ?? cached?.bpm;
      const key = fromLib?.key ?? cached?.key;
      if (!genre && !year && !bpm && !key && !fromLib?.albumArtist) return undefined;
      return { album: fromLib?.album, albumArtist: fromLib?.albumArtist, genre, year, bpm, key };
    };
    return (record: ListeningRecord) => {
      if (!known.has(record.trackId)) known.set(record.trackId, find(record));
      return known.get(record.trackId);
    };
  }, [libraryTrackMeta]);

  const stats = useMemo(
    () => statsFor(history, range, today, { limit: 25, sortBy, recentLimit: 100, trackLookup }),
    [history, range, today, sortBy, trackLookup]
  );
  const rangeName = describeRange(range, today);
  const allTime = range.kind === "all";
  const { to: rangeEndDay } = rangeDays(range, today);

  const finder = useMemo(() => new TrackFinder(libraryTracks, serverKey), [libraryTracks, serverKey]);

  // The one with the most songs, if they're here to hear again
  const longest = useMemo(() => {
    const sitting = canPlayLocal() ? longestSitting(filterRecordsForRange(history, range, today)) : null;
    return sitting && { sitting, tracks: eveningTracks(sitting, finder) };
  }, [history, range, today, finder]);

  const handlePlayTrack = (track: LocalTrack) => {
    void playLocalTracks([track]);
  };
  const handleQueueNext = (track: LocalTrack) => {
    void queueLocalTracks([track], "next").then((queued) => {
      if (queued) useMessageStore.getState().show(`Playing ${nameSongs([track])} next`);
    });
  };

  const handleExport = async (format: "csv" | "json") => {
    setExportStatus(null);
    const records = filterRecordsForRange(history, range, today);
    const slug = rangeName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "stats";
    const filename = `glint-stats-${slug}.${format}`;
    const content = format === "csv" ? buildCsv(records) : JSON.stringify(records, null, 2);
    try {
      const saved = await saveFile(filename, content);
      if (saved) setExportStatus(`Exported ${records.length.toLocaleString()} plays to ${filename}.`);
    } catch {
      setExportStatus("Export failed. Try another folder.");
    }
  };

  // Build SVG polyline points for the listening trend
  const maxTrend = Math.max(1, ...stats.trend.map((p) => (trendMetric === "minutes" ? p.minutes : p.plays)));
  const maxHour = Math.max(1, ...stats.byHour);
  const maxWeekday = Math.max(1, ...stats.byWeekday);

  const chartH = 164;
  const padX = 24;
  const padY = 16;
  const innerW = chartW - padX * 2;
  const innerH = chartH - padY * 2;

  const trendPoints = stats.trend.map((d, i) => {
    const val = trendMetric === "minutes" ? d.minutes : d.plays;
    const x = padX + (stats.trend.length > 1 ? i / (stats.trend.length - 1) : 0.5) * innerW;
    const y = padY + innerH - (val / maxTrend) * innerH;
    return { x, y, val, ...d };
  });

  const last = trendPoints.length - 1;
  const trendKeys = useCellKeys(trendPoints.length, 1, 0, Math.max(0, last));
  const dateMarks = trendPoints.length > 0 ? [...new Set([0, 1 / 3, 2 / 3, 1].map((part) => Math.round(part * last)))] : [];

  const linePath = trendPoints
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");
  const areaPath =
    trendPoints.length > 0
      ? `${linePath} L ${trendPoints[trendPoints.length - 1].x.toFixed(1)} ${(chartH - padY).toFixed(1)} L ${trendPoints[0].x.toFixed(1)} ${(chartH - padY).toFixed(1)} Z`
      : "";

  const activeTrendPoint = hoveredTrendIdx !== null ? trendPoints[hoveredTrendIdx] ?? null : null;

  const handleChartPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (trendPoints.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const relX = ((e.clientX - rect.left) / rect.width) * chartW;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < trendPoints.length; i++) {
      const dist = Math.abs(trendPoints[i].x - relX);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    setHoveredTrendIdx(bestIdx);
  };

  const leaderLimit = showAllLeaders ? 25 : 8;
  const visibleTracks = stats.topTracks.slice(0, leaderLimit);
  const visibleArtists = stats.topArtists.slice(0, leaderLimit);
  const visibleAlbums = stats.topAlbums.slice(0, leaderLimit);
  const activeLeaderTotal =
    leaderboardTab === "songs"
      ? stats.topTracks.length
      : leaderboardTab === "artists"
        ? stats.topArtists.length
        : stats.topAlbums.length;

  const visibleRecent = showAllRecent ? stats.recent : stats.recent.slice(0, 8);

  const visibleProfileCardCount =
    (stats.topGenres.length > 0 ? 1 : 0) +
    (stats.sourceBreakdown.length > 0 ? 1 : 0) +
    (stats.decades.length > 0 ? 1 : 0) +
    (stats.bpmProfile || stats.keyProfile ? 1 : 0) +
    1;
  const spanListeningStyle = visibleProfileCardCount % 2 === 1;
  const maxGenrePlays = Math.max(1, ...stats.topGenres.map((g) => g.plays));
  const maxDecadePlays = Math.max(1, ...stats.decades.map((d) => d.plays));
  const maxBpmBucketPlays = Math.max(1, ...(stats.bpmProfile?.buckets.map((b) => b.plays) ?? [1]));

  const shareData: RangeCardData = useMemo(
    () => ({
      rangeLabel: rangeName,
      totalMs: stats.totalMs,
      totalPlays: stats.totalPlays,
      uniqueArtists: stats.uniqueArtists,
      activeDays: stats.activeDaysCount,
      streak: stats.streak,
      discoveryRate: stats.discoveryRate,
      topArtist: stats.topArtists[0] ?? null,
      topSongs: stats.topTracks.slice(0, 3),
    }),
    [rangeName, stats]
  );

  const receipt = useMemo(
    () => ({
      rangeLabel: rangeName,
      songs: stats.topTracks.slice(0, 10),
      totalMs: stats.totalMs,
      totalPlays: stats.totalPlays,
      uniqueSongs: stats.uniqueTracks,
      uniqueArtists: stats.uniqueArtists,
    }),
    [rangeName, stats]
  );

  const renderSongRow = (t: TopTrackStat, i: number) => {
    const matched = finder.findSong(t.name, t.artist, t.durationMs);
    return (
      <div
        key={`${t.trackId}-${i}`}
        className="group flex items-center gap-3 rounded-xl px-2.5 py-2 hover:bg-accent/45 transition-colors"
      >
        <span className="w-6 text-xs font-semibold text-muted-foreground tabular-nums">{i + 1}</span>
        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-muted/50 flex items-center justify-center text-xs text-muted-foreground">
          {t.albumArt ? (
            <img src={t.albumArt} alt="" className="h-full w-full object-cover" />
          ) : (
            <Disc3 className="h-4 w-4 opacity-50" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{t.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {t.artist}
            {t.album ? ` · ${t.album}` : ""}
          </p>
        </div>
        {matched && (
          <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              aria-label={`Play ${t.name}`}
              title="Play now"
              onClick={() => handlePlayTrack(matched)}
            >
              <Play className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              aria-label={`Queue ${t.name} next`}
              title="Queue next"
              onClick={() => handleQueueNext(matched)}
            >
              <ListPlus className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
        <div className="text-right shrink-0">
          <span className="block text-xs font-semibold text-primary tabular-nums">
            {sortBy === "ms" ? formatDurationMs(t.ms) : `${t.plays}×`}
          </span>
          <span className="block text-xs text-muted-foreground tabular-nums">
            {sortBy === "ms" ? `${t.plays}×` : `${Math.max(1, Math.round(t.ms / 60_000))}m`}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className={PAGE}>
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <Title />
        <div className="flex flex-wrap items-center gap-2">
          {stats.totalPlays > 0 && (
            <Button variant="outline" size="sm" onClick={() => setShareOpen(true)}>
              <Share2 className="h-3.5 w-3.5" /> Share range
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                <Download className="h-3.5 w-3.5" /> Export
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void handleExport("csv")}>Export CSV ({rangeName})</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void handleExport("json")}>Export JSON ({rangeName})</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="outline" size="sm" onClick={() => setReviewOpen(true)}>
            <Sparkles className="h-3.5 w-3.5" /> Year in review
          </Button>
        </div>
      </div>

      <RangePicker range={range} today={today} onPick={pickRange} />

      {exportStatus && (
        <p role="status" className="text-xs text-muted-foreground">
          {exportStatus}
        </p>
      )}

      <HistoryError />

      {/* Hero KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="glass-panel">
          <CardContent className="p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Listening time</span>
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/15 text-primary">
                <Clock className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="flex items-baseline gap-2 flex-wrap">
              <p className="text-2xl font-bold tabular-nums leading-tight">{formatTotalTime(stats.totalMinutes)}</p>
              <DeltaBadge delta={stats.comparison?.totalMs} />
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">
              {stats.activeDaysCount} {stats.activeDaysCount === 1 ? "day" : "days"}
              {stats.dailyAvgMinutes > 0 ? ` · ${formatTotalTime(stats.dailyAvgMinutes)}/day` : ""}
            </p>
          </CardContent>
        </Card>

        <Card className="glass-panel">
          <CardContent className="p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Songs played</span>
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-500/15 text-violet-600 dark:text-violet-400">
                <Music className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="flex items-baseline gap-2 flex-wrap">
              <p className="text-2xl font-bold tabular-nums leading-tight">{stats.totalPlays.toLocaleString()}</p>
              <DeltaBadge delta={stats.comparison?.totalPlays} />
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">
              {stats.uniqueTracks.toLocaleString()} unique
              {stats.completionRate !== null ? ` · ${Math.round(stats.completionRate * 100)}% played` : ""}
            </p>
          </CardContent>
        </Card>

        <Card className="glass-panel">
          <CardContent className="p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Artists</span>
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-400">
                <Users className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="flex items-baseline gap-2 flex-wrap">
              <p className="text-2xl font-bold tabular-nums leading-tight">{stats.uniqueArtists.toLocaleString()}</p>
              <DeltaBadge delta={stats.comparison?.uniqueArtists} />
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">
              {stats.discoveryRate !== null
                ? `${Math.round(stats.discoveryRate * 100)}% discovery (${stats.newTracksCount} new)`
                : allTime
                  ? "all time"
                  : "in this range"}
            </p>
          </CardContent>
        </Card>

        <Card className="glass-panel">
          <CardContent className="p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">{allTime ? "Current streak" : "Best streak"}</span>
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-400">
                <Flame className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="flex items-baseline gap-2">
              <p className="text-2xl font-bold tabular-nums leading-tight">
                {stats.streak} {stats.streak === 1 ? "day" : "days"}
              </p>
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">
              {allTime
                ? `Best ever: ${stats.longestStreak} ${stats.longestStreak === 1 ? "day" : "days"}`
                : `Current: ${stats.currentStreak} ${stats.currentStreak === 1 ? "day" : "days"}`}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Interactive Listening Trend Chart */}
      <Card className="glass-panel">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <TrendingUp className="h-4 w-4 text-primary" />
              {rangeName}
            </CardTitle>
            <CardDescription>
              {trendMetric === "minutes" ? `Minutes listened each ${stats.unit}.` : `Songs played each ${stats.unit}.`}
            </CardDescription>
          </div>
          <Segmented
            label="Trend metric"
            options={TREND_METRICS}
            value={trendMetric}
            onChange={(v) => setTrendMetric(v)}
          />
        </CardHeader>
        <CardContent>
          <div ref={chartRef} className="relative w-full">
            {activeTrendPoint && (
              <div
                className="pointer-events-none absolute top-0 z-10 w-48 -translate-x-1/2 rounded-xl border border-border/80 bg-popover/95 px-3 py-2 text-xs shadow-lg backdrop-blur-md"
                style={{
                  left: Math.min(Math.max(activeTrendPoint.x, 100), Math.max(100, chartW - 100)),
                }}
              >
                <p className="font-semibold text-foreground">
                  {stats.unit === "week" ? `Week of ${activeTrendPoint.label}` : activeTrendPoint.label}
                </p>
                <p className="mt-0.5 tabular-nums text-muted-foreground">
                  <span className="font-semibold text-primary">{formatTotalTime(activeTrendPoint.minutes)}</span> ·{" "}
                  {activeTrendPoint.plays} {activeTrendPoint.plays === 1 ? "play" : "plays"}
                </p>
                {activeTrendPoint.topTrack && (
                  <p className="mt-1 truncate text-[11px] text-muted-foreground border-t border-border/50 pt-1">
                    Top: <span className="text-foreground font-medium">{activeTrendPoint.topTrack.name}</span>
                  </p>
                )}
              </div>
            )}
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="block h-40 w-full overflow-visible select-none touch-none"
              role="group"
              {...trendKeys.cells}
              aria-label={`${trendMetric === "minutes" ? "Minutes listened" : "Songs played"} each ${stats.unit}: ${rangeName}`}
              onPointerMove={handleChartPointerMove}
              onPointerLeave={() => setHoveredTrendIdx(null)}
            >
              <defs>
                <linearGradient id="glintTrendFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.4" />
                  <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              {[0, 0.5, 1].map((ratio) => {
                const y = padY + innerH * ratio;
                return (
                  <line
                    key={ratio}
                    x1={padX}
                    x2={chartW - padX}
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    strokeOpacity="0.1"
                    strokeDasharray="3 3"
                  />
                );
              })}
              {areaPath && <path d={areaPath} fill="url(#glintTrendFill)" />}
              {linePath && (
                <path
                  d={linePath}
                  fill="none"
                  stroke="var(--primary)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {activeTrendPoint && (
                <line
                  x1={activeTrendPoint.x}
                  x2={activeTrendPoint.x}
                  y1={padY}
                  y2={chartH - padY}
                  stroke="var(--primary)"
                  strokeOpacity="0.45"
                  strokeDasharray="3 3"
                />
              )}
              {trendPoints.map((pt, idx) => {
                const isHovered = hoveredTrendIdx === idx;
                return (
                  <g
                    key={pt.day}
                    data-cell={idx}
                    tabIndex={trendKeys.tabIndex(idx)}
                    role="img"
                    aria-label={`${pt.label}: ${pt.minutes} minutes, ${pt.plays} plays`}
                    onFocus={() => setHoveredTrendIdx(idx)}
                    onBlur={() => setHoveredTrendIdx(null)}
                    className="outline-none"
                  >
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isHovered ? 6 : pt.val > 0 ? 3.5 : 2}
                      fill={pt.val > 0 || isHovered ? "var(--primary)" : "var(--muted-foreground)"}
                      fillOpacity={pt.val > 0 || isHovered ? 1 : 0.35}
                      stroke={isHovered ? "var(--background)" : "none"}
                      strokeWidth={isHovered ? 2 : 0}
                    />
                  </g>
                );
              })}
            </svg>
          </div>
          <div className="relative mt-1.5 h-4 text-xs text-muted-foreground">
            {dateMarks.map((i) => (
              <span key={i} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: trendPoints[i].x }}>
                {trendPoints[i].label}
              </span>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Listening Rhythm + Sessions & Habits */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="glass-panel lg:col-span-2">
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-base">
                {rhythmMode === "heatmap" ? (
                  <Grid3X3 className="h-4 w-4 text-primary" />
                ) : rhythmMode === "calendar" ? (
                  <Calendar className="h-4 w-4 text-primary" />
                ) : (
                  <BarChart3 className="h-4 w-4 text-primary" />
                )}
                Listening rhythm
              </CardTitle>
              <CardDescription>
                {stats.peakWindow
                  ? `Peak window: ${DAY_LABELS[stats.peakWindow.day]} around ${formatHour(stats.peakWindow.hour)} (${stats.peakWindow.plays} ${stats.peakWindow.plays === 1 ? "play" : "plays"}).`
                  : "When you listen across the week."}
              </CardDescription>
            </div>
            <Segmented
              label="Rhythm view"
              options={RHYTHM_MODES}
              value={rhythmMode}
              onChange={(v) => setRhythmMode(v)}
            />
          </CardHeader>
          <CardContent>
            {rhythmMode === "heatmap" && (
              <DayHourHeatmap matrix={stats.dayHourMatrix} msMatrix={stats.dayHourMsMatrix} />
            )}
            {rhythmMode === "calendar" && (
              <CalendarHeatmap calendarDays={stats.calendarDays} endDay={rangeEndDay} />
            )}
            {rhythmMode === "bars" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div>
                  <p className="mb-2 text-xs font-medium text-muted-foreground">By hour of day</p>
                  <div className="flex h-24 items-end gap-1">
                    {stats.byHour.map((count, hour) => {
                      const isPeak = count > 0 && hour === stats.peakHour;
                      return (
                        <div
                          key={hour}
                          className="flex flex-1 flex-col items-center justify-end h-full"
                          title={`${formatHour(hour)} — ${count} plays`}
                        >
                          <div
                            className={
                              isPeak
                                ? "w-full rounded-t-sm bg-primary shadow-[0_0_10px_var(--primary)]"
                                : "w-full rounded-t-sm bg-primary/70"
                            }
                            style={{
                              height: `${count === 0 ? 6 : Math.max(10, Math.round((count / maxHour) * 100))}%`,
                              opacity: count === 0 ? 0.18 : 1,
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-1.5 flex justify-between text-[11px] text-muted-foreground">
                    <span>12a</span>
                    <span>6a</span>
                    <span>12p</span>
                    <span>6p</span>
                    <span>11p</span>
                  </div>
                </div>
                <div>
                  <p className="mb-2 text-xs font-medium text-muted-foreground">By weekday</p>
                  <div className="flex h-24 items-end gap-2">
                    {stats.byWeekday.map((count, idx) => (
                      <div
                        key={DAY_LABELS[idx]}
                        className="flex flex-1 flex-col items-center justify-end h-full gap-1"
                        title={`${DAY_LABELS[idx]} — ${count} plays`}
                      >
                        <span className="text-[10px] tabular-nums text-muted-foreground">{count > 0 ? count : ""}</span>
                        <div className="w-full flex-1 flex items-end">
                          <div
                            className="w-full rounded-t-md bg-primary/80"
                            style={{
                              height: `${count === 0 ? 8 : Math.max(12, Math.round((count / maxWeekday) * 100))}%`,
                              opacity: count === 0 ? 0.18 : 1,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-1.5 flex justify-between text-[11px] text-muted-foreground">
                    {DAY_LABELS.map((day) => (
                      <span key={day} className="flex-1 text-center">
                        {day.slice(0, 2)}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Sessions & Habits */}
        <Card className="glass-panel">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Headphones className="h-4 w-4 text-primary" />
              Sessions & habits
            </CardTitle>
            <CardDescription>Listening sessions grouped by &lt;30m gaps.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3.5">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-border/50 bg-background/30 p-3">
                <p className="text-[11px] text-muted-foreground">Sessions</p>
                <p className="mt-0.5 text-lg font-bold tabular-nums">{stats.sessions.count.toLocaleString()}</p>
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  {stats.sessions.avgPlays > 0 ? `${stats.sessions.avgPlays} songs avg` : "—"}
                </p>
              </div>
              <div className="rounded-xl border border-border/50 bg-background/30 p-3">
                <p className="text-[11px] text-muted-foreground">Avg session</p>
                <p className="mt-0.5 text-lg font-bold tabular-nums">
                  {stats.sessions.count > 0 ? formatDurationMs(stats.sessions.avgMs) : "—"}
                </p>
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  {stats.sessions.longestMs > 0 ? `Longest: ${formatDurationMs(stats.sessions.longestMs)}` : "—"}
                </p>
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Activity className="h-3.5 w-3.5 text-primary" /> Completion rate
                  </span>
                  <span className="font-semibold tabular-nums">
                    {stats.completionRate !== null ? `${Math.round(stats.completionRate * 100)}%` : "—"}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{ width: `${stats.completionRate !== null ? Math.round(stats.completionRate * 100) : 0}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Compass className="h-3.5 w-3.5 text-primary" /> Discovery rate
                  </span>
                  <span className="font-semibold tabular-nums">
                    {stats.discoveryRate !== null ? `${Math.round(stats.discoveryRate * 100)}%` : "—"}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{ width: `${stats.discoveryRate !== null ? Math.round(stats.discoveryRate * 100) : 0}%` }}
                  />
                </div>
              </div>

              {stats.sessions.longestPlays > 0 && (
                <div className="flex items-center justify-between rounded-lg bg-background/30 px-3 py-2 text-xs">
                  <span className="text-muted-foreground">Longest binge</span>
                  <span className="font-semibold tabular-nums">
                    {formatDurationMs(stats.sessions.longestMs)} · {stats.sessions.longestPlays} songs
                  </span>
                </div>
              )}
              {longest && longest.tracks.length > 2 && (
                <Button variant="secondary" size="sm" className="w-full" onClick={() => replayEvening(longest.sitting, longest.tracks)}>
                  <Play className="fill-current" /> Play that one again, from {new Date(longest.sitting.from).toLocaleDateString(undefined, { month: "long", day: "numeric" })}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Interactive Leaderboards */}
      <Card className="glass-panel">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <div className="max-w-full overflow-x-auto">
            <Segmented
              label="Leaderboard"
              options={LEADERBOARD_TABS}
              value={leaderboardTab}
              onChange={(v) => setLeaderboardTab(v)}
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground hidden sm:inline">Sort by</span>
            <Segmented
              label="Sort leaderboard"
              options={SORT_OPTIONS}
              value={sortBy}
              onChange={(v) => setSortBy(v)}
            />
          </div>
        </CardHeader>
        <CardContent className="space-y-2">
          {leaderboardTab === "songs" &&
            (visibleTracks.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                Nothing played in this time.
              </p>
            ) : (
              <div className="divide-y divide-border/30">{visibleTracks.map(renderSongRow)}</div>
            ))}

          {leaderboardTab === "artists" &&
            (visibleArtists.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                Nothing played in this time.
              </p>
            ) : (
              <div className="space-y-1.5">
                {visibleArtists.map((artist, i) => {
                  const share =
                    sortBy === "ms"
                      ? stats.totalMs > 0
                        ? Math.round((artist.ms / stats.totalMs) * 100)
                        : 0
                      : stats.totalPlays > 0
                        ? Math.round((artist.plays / stats.totalPlays) * 100)
                        : 0;
                  const topMetric = sortBy === "ms" ? stats.topArtists[0].ms : stats.topArtists[0].plays;
                  const val = sortBy === "ms" ? artist.ms : artist.plays;
                  const barPct = topMetric > 0 ? Math.max(4, Math.round((val / topMetric) * 100)) : 0;
                  return (
                    <button
                      key={artist.name}
                      type="button"
                      onClick={() => setSelectedArtist(artist.name)}
                      className="w-full rounded-xl px-3 py-2 text-left hover:bg-accent/45 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="truncate font-medium">
                          <span className="inline-block w-6 text-xs text-muted-foreground tabular-nums">{i + 1}</span>
                          {artist.name}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          {artist.plays} {artist.plays === 1 ? "play" : "plays"} · {formatDurationMs(artist.ms)} · {share}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${barPct}%` }} />
                      </div>
                    </button>
                  );
                })}
                <p className="pt-1 text-[11px] text-muted-foreground">Click any artist to inspect their full history and top tracks.</p>
              </div>
            ))}

          {leaderboardTab === "albums" &&
            (visibleAlbums.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No album metadata recorded in this range yet. New plays will automatically appear here.
              </p>
            ) : (
              <div className="divide-y divide-border/30">
                {visibleAlbums.map((album, i) => (
                  <div key={`${album.name}-${album.artist}-${i}`} className="flex items-center gap-3 px-2.5 py-2">
                    <span className="w-6 text-xs font-semibold text-muted-foreground tabular-nums">{i + 1}</span>
                    <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-muted/50 flex items-center justify-center text-xs text-muted-foreground">
                      {album.albumArt ? (
                        <img src={album.albumArt} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <Disc3 className="h-4 w-4 opacity-50" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{album.name}</p>
                      <p className="truncate text-xs text-muted-foreground">{album.artist}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="block text-xs font-semibold text-primary tabular-nums">
                        {sortBy === "ms" ? formatDurationMs(album.ms) : `${album.plays}×`}
                      </span>
                      <span className="block text-xs text-muted-foreground tabular-nums">
                        {sortBy === "ms" ? `${album.plays}×` : `${Math.max(1, Math.round(album.ms / 60_000))}m`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ))}

          {activeLeaderTotal > 8 && (
            <div className="flex justify-center pt-2">
              <Button variant="ghost" size="sm" onClick={() => setShowAllLeaders((v) => !v)}>
                {showAllLeaders ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" /> Show top 8
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" /> Show top {activeLeaderTotal}
                  </>
                )}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Music Profile & Nerd Stats */}
      {stats.totalPlays > 0 && (
        <section className="space-y-4" aria-labelledby="music-profile-heading">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 id="music-profile-heading" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
                <Sparkles className="h-4 w-4 text-primary" />
                Music profile &amp; nerd stats
              </h2>
              <p className="text-xs text-muted-foreground">
                Genres, sources, release eras, tempo, musical keys, and listening habits for {rangeName.toLowerCase()}.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Top Genres Card */}
            {stats.topGenres.length > 0 && (
              <Card className="glass-panel">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Tag className="h-4 w-4 text-primary" />
                    Top genres
                  </CardTitle>
                  <CardDescription>Most played genres across your library and history.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {stats.topGenres.slice(0, 8).map((g) => {
                    const sharePct = formatSharePct(g.share);
                    const barPct = Math.max(4, Math.round((g.plays / maxGenrePlays) * 100));
                    return (
                      <div key={g.genre} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-medium text-foreground">{g.genre}</span>
                          <span className="shrink-0 text-muted-foreground tabular-nums">
                            {g.plays.toLocaleString()} {g.plays === 1 ? "play" : "plays"} · {formatDurationMs(g.ms)} · {sharePct}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                          <div
                            className="h-full rounded-full bg-primary transition-all"
                            style={{ width: `${barPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            )}

            {/* Listening by Source Card */}
            {stats.sourceBreakdown.length > 0 && (
              <Card className="glass-panel">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Radio className="h-4 w-4 text-primary" />
                    Listening by source
                  </CardTitle>
                  <CardDescription>Breakdown of plays by player or external app.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div
                    className="flex h-3 w-full overflow-hidden rounded-full bg-secondary gap-0.5"
                    role="img"
                    aria-label="Listening share by source"
                  >
                    {stats.sourceBreakdown.map((src, i) => {
                      const sharePct = formatSharePct(src.share);
                      const widthPct = src.share > 1 ? src.share : src.share * 100;
                      if (widthPct <= 0) return null;
                      return (
                        <div
                          key={src.source}
                          className="h-full first:rounded-l-full last:rounded-r-full transition-all"
                          style={{
                            width: `${Math.max(2, widthPct)}%`,
                            backgroundColor: SOURCE_COLORS[i % SOURCE_COLORS.length],
                          }}
                          title={`${src.source}: ${src.plays.toLocaleString()} plays (${sharePct}%)`}
                        />
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {stats.sourceBreakdown.map((src, i) => {
                      const sharePct = formatSharePct(src.share);
                      return (
                        <div
                          key={src.source}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border/50 bg-background/30 px-2.5 py-2 text-xs"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: SOURCE_COLORS[i % SOURCE_COLORS.length] }}
                            />
                            <span className="truncate font-medium text-foreground">{src.source}</span>
                          </span>
                          <span className="shrink-0 text-muted-foreground tabular-nums">
                            {src.plays.toLocaleString()} · <span className="font-semibold text-foreground">{sharePct}%</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Release Decades Card */}
            {stats.decades.length > 0 && (
              <Card className="glass-panel">
                <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 space-y-0 pb-3">
                  <div className="space-y-1">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <History className="h-4 w-4 text-primary" />
                      Release decades
                    </CardTitle>
                    <CardDescription>When the music you listen to was released.</CardDescription>
                  </div>
                  {stats.avgReleaseYear !== null && (
                    <span className="inline-flex items-center rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary tabular-nums">
                      Avg release year: {Math.round(stats.avgReleaseYear)}
                    </span>
                  )}
                </CardHeader>
                <CardContent>
                  <div className="flex h-36 items-end gap-2 pt-2">
                    {stats.decades.map((d) => {
                      const isPeak = d.plays === maxDecadePlays && d.plays > 0;
                      const heightPct = d.plays === 0 ? 6 : Math.max(12, Math.round((d.plays / maxDecadePlays) * 100));
                      return (
                        <div
                          key={d.decade}
                          className="flex h-full flex-1 flex-col items-center justify-end gap-1.5 min-w-0"
                          title={`${d.decade}: ${d.plays.toLocaleString()} plays (${formatDurationMs(d.ms)})`}
                        >
                          <span className="text-[10px] font-medium text-muted-foreground tabular-nums">
                            {d.plays > 0 ? d.plays.toLocaleString() : ""}
                          </span>
                          <div className="flex w-full flex-1 items-end">
                            <div
                              className={
                                isPeak
                                  ? "w-full rounded-t-md bg-primary shadow-[0_0_12px_var(--primary)] transition-all"
                                  : "w-full rounded-t-md bg-primary/75 transition-all"
                              }
                              style={{ height: `${heightPct}%`, opacity: d.plays === 0 ? 0.2 : 1 }}
                            />
                          </div>
                          <span className="truncate max-w-full text-[11px] font-medium text-muted-foreground tabular-nums">
                            {d.decade}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Tempo & Musical Key Card */}
            {(stats.bpmProfile || stats.keyProfile) && (
              <Card className="glass-panel">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Gauge className="h-4 w-4 text-primary" />
                    Tempo &amp; musical key
                  </CardTitle>
                  <CardDescription>
                    {[
                      stats.bpmProfile ? `${stats.bpmProfile.count.toLocaleString()} plays with BPM` : null,
                      stats.keyProfile ? `${stats.keyProfile.count.toLocaleString()} plays with key` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  {stats.bpmProfile && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground">Tempo distribution</span>
                        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                          <span className="rounded-full bg-primary/15 px-2.5 py-0.5 font-semibold text-primary">
                            Avg {Math.round(stats.bpmProfile.avgBpm)} BPM
                          </span>
                          <span className="text-muted-foreground">
                            {Math.round(stats.bpmProfile.minBpm)}–{Math.round(stats.bpmProfile.maxBpm)} BPM
                          </span>
                        </div>
                      </div>
                      <div className="grid grid-cols-4 gap-2">
                        {stats.bpmProfile.buckets.map((bucket) => {
                          const isPeak = bucket.plays === maxBpmBucketPlays && bucket.plays > 0;
                          const heightPct =
                            bucket.plays === 0 ? 8 : Math.max(16, Math.round((bucket.plays / maxBpmBucketPlays) * 100));
                          return (
                            <div
                              key={bucket.label}
                              className="flex flex-col items-center gap-1.5 rounded-xl border border-border/50 bg-background/30 px-2 py-2.5"
                              title={`${bucket.label} (${bucket.range}): ${bucket.plays.toLocaleString()} plays`}
                            >
                              <span className="text-[11px] font-semibold tabular-nums text-foreground">
                                {bucket.plays.toLocaleString()}
                              </span>
                              <div className="flex h-14 w-full items-end justify-center px-2">
                                <div
                                  className={
                                    isPeak
                                      ? "w-full max-w-8 rounded-t-md bg-primary shadow-[0_0_10px_var(--primary)]"
                                      : "w-full max-w-8 rounded-t-md bg-primary/70"
                                  }
                                  style={{ height: `${heightPct}%`, opacity: bucket.plays === 0 ? 0.2 : 1 }}
                                />
                              </div>
                              <div className="text-center leading-tight">
                                <p className="text-[11px] font-medium text-foreground truncate">{bucket.label}</p>
                                <p className="text-[10px] text-muted-foreground tabular-nums">{bucket.range}</p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {stats.keyProfile && (
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs tabular-nums">
                          <span className="font-medium text-foreground">
                            Major <span className="text-primary">{Math.round(stats.keyProfile.majorPct)}%</span>
                          </span>
                          <span className="font-medium text-foreground">
                            Minor <span className="text-violet-600 dark:text-violet-400">{Math.round(stats.keyProfile.minorPct)}%</span>
                          </span>
                        </div>
                        <div
                          className="flex h-2.5 w-full overflow-hidden rounded-full bg-secondary gap-0.5"
                          role="img"
                          aria-label={`Major ${Math.round(stats.keyProfile.majorPct)}%, Minor ${Math.round(stats.keyProfile.minorPct)}%`}
                        >
                          {stats.keyProfile.majorPct > 0 && (
                            <div
                              className="h-full rounded-l-full bg-primary transition-all"
                              style={{ width: `${stats.keyProfile.majorPct}%` }}
                            />
                          )}
                          {stats.keyProfile.minorPct > 0 && (
                            <div
                              className="h-full rounded-r-full bg-violet-500 transition-all"
                              style={{ width: `${stats.keyProfile.minorPct}%` }}
                            />
                          )}
                        </div>
                      </div>

                      {stats.keyProfile.topKeys.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-xs font-medium text-muted-foreground">Top keys</p>
                          <div className="flex flex-wrap gap-1.5">
                            {stats.keyProfile.topKeys.slice(0, 8).map((k) => (
                              <span
                                key={`${k.key}-${k.camelot ?? ""}`}
                                className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-background/40 px-2.5 py-1 text-xs"
                              >
                                <span className="font-medium text-foreground">{k.key}</span>
                                {k.camelot && (
                                  <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary tabular-nums">
                                    {k.camelot}
                                  </span>
                                )}
                                <span className="text-[11px] text-muted-foreground tabular-nums">{k.plays}×</span>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {/* Listening Style (Nerd Metrics) Card */}
            <Card className={`glass-panel ${spanListeningStyle ? "md:col-span-2" : ""}`}>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <SlidersHorizontal className="h-4 w-4 text-primary" />
                  Listening style
                </CardTitle>
                <CardDescription>Album depth, concentration, and track length distribution.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div
                  className={`grid gap-2.5 ${
                    stats.nerdMetrics.albumListenerPct !== null ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-2"
                  }`}
                >
                  {stats.nerdMetrics.albumListenerPct !== null && (
                    <div className="rounded-xl border border-border/50 bg-background/30 p-3">
                      <p className="text-[11px] font-medium text-muted-foreground">Album listener</p>
                      <p className="mt-0.5 text-xl font-bold tabular-nums text-foreground">
                        {Math.round(stats.nerdMetrics.albumListenerPct)}%
                      </p>
                      <p className="text-[11px] text-muted-foreground tabular-nums">
                        {Math.max(0, 100 - Math.round(stats.nerdMetrics.albumListenerPct))}% shuffle / mixed
                      </p>
                    </div>
                  )}

                  <div className="rounded-xl border border-border/50 bg-background/30 p-3">
                    <p className="text-[11px] font-medium text-muted-foreground">Top-10 concentration</p>
                    <p className="mt-0.5 text-xl font-bold tabular-nums text-foreground">
                      {Math.round(stats.nerdMetrics.top10ConcentrationPct)}%
                    </p>
                    <p className="text-[11px] text-muted-foreground">of plays in top 10 songs</p>
                  </div>

                  <div className="rounded-xl border border-border/50 bg-background/30 p-3">
                    <p className="text-[11px] font-medium text-muted-foreground">Average track length</p>
                    <p className="mt-0.5 text-xl font-bold tabular-nums text-foreground">
                      {formatTrackLength(stats.nerdMetrics.avgTrackDurationMs)}
                    </p>
                    <p className="text-[11px] text-muted-foreground">mean song duration</p>
                  </div>
                </div>

                {stats.nerdMetrics.lengthBuckets.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-muted-foreground">Track length distribution</span>
                    </div>
                    <div
                      className="flex h-2.5 w-full overflow-hidden rounded-full bg-secondary gap-0.5"
                      role="img"
                      aria-label="Track length distribution"
                    >
                      {stats.nerdMetrics.lengthBuckets.map((bucket, i) => {
                        const sharePct = formatSharePct(bucket.share);
                        const widthPct = bucket.share > 1 ? bucket.share : bucket.share * 100;
                        if (widthPct <= 0) return null;
                        return (
                          <div
                            key={bucket.label}
                            className="h-full first:rounded-l-full last:rounded-r-full transition-all"
                            style={{
                              width: `${Math.max(2, widthPct)}%`,
                              backgroundColor: LENGTH_BUCKET_COLORS[i % LENGTH_BUCKET_COLORS.length],
                            }}
                            title={`${bucket.label}: ${bucket.plays.toLocaleString()} plays (${sharePct}%)`}
                          />
                        );
                      })}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {stats.nerdMetrics.lengthBuckets.map((bucket, i) => {
                        const sharePct = formatSharePct(bucket.share);
                        return (
                          <div
                            key={bucket.label}
                            className="flex items-center justify-between gap-2 rounded-lg border border-border/40 bg-background/25 px-2.5 py-1.5 text-xs"
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: LENGTH_BUCKET_COLORS[i % LENGTH_BUCKET_COLORS.length] }}
                              />
                              <span className="truncate text-muted-foreground">{bucket.label}</span>
                            </span>
                            <span className="shrink-0 font-semibold text-foreground tabular-nums">
                              {sharePct}%
                              <span className="ml-1 font-normal text-muted-foreground">({bucket.plays.toLocaleString()})</span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </section>
      )}

      {/* Recently Played */}
      {stats.recent.length > 0 && (
        <Card className="glass-panel">
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">Recent activity</CardTitle>
            {stats.recent.length > 8 && (
              <Button variant="ghost" size="sm" onClick={() => setShowAllRecent((v) => !v)}>
                {showAllRecent ? "Show less" : `Show all (${stats.recent.length})`}
              </Button>
            )}
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {visibleRecent.map((item, idx) => (
              <div
                key={`${item.trackId}-${item.playedAt}-${idx}`}
                className="flex min-w-0 items-center gap-3 rounded-xl border border-border/50 bg-background/30 px-3 py-2"
              >
                <div className="h-9 w-9 shrink-0 overflow-hidden rounded-md bg-muted/50 flex items-center justify-center text-xs text-muted-foreground">
                  {item.albumArt ? (
                    <img src={item.albumArt} alt="" className="h-full w-full object-cover" />
                  ) : (
                    "♪"
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">{item.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {item.artist}
                    {item.album ? ` · ${item.album}` : ""}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <span
                    className="block text-xs text-muted-foreground tabular-nums"
                    title={new Date(item.playedAt).toLocaleString()}
                  >
                    {formatRelativeTime(item.playedAt)}
                  </span>
                  {item.source && (
                    <span className="block max-w-20 truncate text-[10px] text-muted-foreground/80">
                      {item.source}
                    </span>
                  )}
                  {!item.source && playedMs(item) > 0 && (
                    <span className="block text-[10px] text-muted-foreground/70 tabular-nums">
                      {formatDurationMs(playedMs(item))}
                    </span>
                  )}
                </div>
                <PlayMenu play={item} />
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <CountedAppsButton />
        <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => { setConfirmClear(true); void useBackupFolder.getState().load(); }}>
          <Trash2 className="h-3.5 w-3.5" />
          Clear listening history
        </Button>
      </div>

      {reviewOpen && <YearReviewDialog onClose={() => setReviewOpen(false)} />}
      {shareOpen && <RangeShareDialog data={shareData} receipt={receipt} onClose={() => setShareOpen(false)} />}
      {selectedArtist && (
        <ArtistDrilldownDialog
          artistName={selectedArtist}
          history={history}
          finder={finder}
          onPlay={handlePlayTrack}
          onQueueNext={handleQueueNext}
          onClose={() => setSelectedArtist(null)}
        />
      )}
      {confirmClear && (
        <ConfirmDialog
          title="Clear your listening history?"
          description={`This deletes every play, streak and chart on this device. It can't be undone. ${historyLeftIn(backupFolder)}`}
          action="Clear history"
          permanent
          onConfirm={() => void clearStats().then(startBackupsOver).catch((e) => console.warn("Couldn't clear the listening history:", e))}
          onClose={() => setConfirmClear(false)}
        />
      )}
    </div>
  );
}
