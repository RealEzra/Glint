import { useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Calendar,
  Clock,
  Disc3,
  Flame,
  Music,
  Sparkles,
  Trash2,
  TrendingUp,
  Users,
} from "lucide-react";
import { YearReviewDialog } from "@/components/shared/YearReviewDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { formatHour, localDayKey, playedMs } from "@/lib/history/types";
import { useExtrasStore } from "@/store/extrasStore";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function formatTotalTime(totalMinutes: number): string {
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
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

export function StatsView() {
  const history = useExtrasStore((s) => s.listeningHistory);
  const clearStats = useExtrasStore((s) => s.clearStats);
  const historyError = useExtrasStore((s) => s.historyError);
  const [confirmClear, setConfirmClear] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);

  // Draw the chart at its real size, so it fills the card and the dates line up with the points
  const chartRef = useRef<HTMLDivElement | null>(null);
  const [chartW, setChartW] = useState(560);
  useEffect(() => {
    if (!chartRef.current) return;
    const observer = new ResizeObserver(([entry]) => setChartW(Math.max(200, Math.floor(entry.contentRect.width))));
    observer.observe(chartRef.current);
    return () => observer.disconnect();
  }, []);

  const stats = useMemo(() => {
    const totalMs = history.reduce((sum, h) => sum + playedMs(h), 0);
    const totalMinutes = Math.round(totalMs / 60_000);

    const trackCounts = new Map<
      string,
      { name: string; artist: string; albumArt?: string; count: number; totalMs: number }
    >();
    const artistCounts = new Map<string, { count: number; totalMs: number }>();
    const byHour = new Array<number>(24).fill(0);
    const byWeekday = new Array<number>(7).fill(0);
    const activeDays = new Set<string>();
    const dayStats = new Map<string, { plays: number; minutes: number }>();

    for (const item of history) {
      const ex = trackCounts.get(item.trackId);
      if (ex) {
        ex.count++;
        ex.totalMs += playedMs(item);
        if (!ex.albumArt && item.albumArt) ex.albumArt = item.albumArt;
      } else {
        trackCounts.set(item.trackId, {
          name: item.name,
          artist: item.artist,
          albumArt: item.albumArt,
          count: 1,
          totalMs: playedMs(item),
        });
      }

      const artEx = artistCounts.get(item.artist);
      if (artEx) {
        artEx.count++;
        artEx.totalMs += playedMs(item);
      } else {
        artistCounts.set(item.artist, { count: 1, totalMs: playedMs(item) });
      }

      const d = new Date(item.playedAt);
      byHour[d.getHours()]++;
      byWeekday[d.getDay()]++;
      const dayKey = localDayKey(d);
      activeDays.add(dayKey);
      const ds = dayStats.get(dayKey) ?? { plays: 0, minutes: 0 };
      ds.plays += 1;
      ds.minutes += playedMs(item) / 60_000;
      dayStats.set(dayKey, ds);
    }

    // Current consecutive day streak
    let currentStreak = 0;
    const today = new Date();
    for (let offset = 0; offset < 365; offset++) {
      const d = new Date(today);
      d.setDate(today.getDate() - offset);
      const key = localDayKey(d);
      if (activeDays.has(key)) {
        currentStreak++;
      } else if (offset === 0) {
        // Allow streak from yesterday if nothing played yet today
        continue;
      } else {
        break;
      }
    }

    // Last 14 days trend
    const last14Days = Array.from({ length: 14 }, (_, idx) => {
      const d = new Date();
      d.setDate(d.getDate() - (13 - idx));
      const key = localDayKey(d);
      const entry = dayStats.get(key) ?? { plays: 0, minutes: 0 };
      return {
        key,
        label: d.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
        plays: entry.plays,
        minutes: Math.round(entry.minutes),
      };
    });

    let peakHour = 0;
    for (let h = 1; h < 24; h++) {
      if (byHour[h] > byHour[peakHour]) peakHour = h;
    }

    const recent = [...history].sort((a, b) => b.playedAt - a.playedAt).slice(0, 10);

    return {
      totalMinutes,
      totalPlays: history.length,
      uniqueTracks: trackCounts.size,
      uniqueArtists: artistCounts.size,
      activeDaysCount: activeDays.size,
      currentStreak,
      peakHour,
      topTracks: Array.from(trackCounts.values())
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
      topArtists: Array.from(artistCounts.entries())
        .sort((a, b) => b[1].count - a[1].count)
        .slice(0, 8),
      byHour,
      maxHour: Math.max(1, ...byHour),
      byWeekday,
      maxWeekday: Math.max(1, ...byWeekday),
      last14Days,
      max14Plays: Math.max(1, ...last14Days.map((d) => d.plays)),
      recent,
    };
  }, [history]);

  // Build SVG polyline points for 14-day listening trend
  const chartH = 144;
  const padX = 24;
  const padY = 14;
  const innerW = chartW - padX * 2;
  const innerH = chartH - padY * 2;

  const trendPoints = stats.last14Days.map((d, i) => {
    const x = padX + (i / Math.max(1, stats.last14Days.length - 1)) * innerW;
    const y = padY + innerH - (d.plays / stats.max14Plays) * innerH;
    return { x, y, ...d };
  });

  const linePath = trendPoints
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");
  const areaPath =
    trendPoints.length > 0
      ? `${linePath} L ${trendPoints[trendPoints.length - 1].x.toFixed(1)} ${(chartH - padY).toFixed(1)} L ${trendPoints[0].x.toFixed(1)} ${(chartH - padY).toFixed(1)} Z`
      : "";

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Stats</h1>
          <p className="text-sm text-muted-foreground">
            What you play, in Glint and in the apps it follows. Kept only on this device.
          </p>
        </div>
        {history.length > 0 && (
          <Button variant="outline" size="sm" onClick={() => setReviewOpen(true)}>
            <Sparkles /> Year in review
          </Button>
        )}
      </div>

      {historyError && (
        <p role="alert" className="text-sm text-amber-500">
          Glint couldn't read or save your listening history. Check that this device has free space, then restart Glint.
        </p>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            label: "Listening time",
            val: formatTotalTime(stats.totalMinutes),
            sub: `on ${stats.activeDaysCount} ${stats.activeDaysCount === 1 ? "day" : "days"}`,
            icon: Clock,
            tone: "bg-primary/15 text-primary",
          },
          {
            label: "Songs played",
            val: String(stats.totalPlays),
            sub: `${stats.uniqueTracks} different`,
            icon: Music,
            tone: "bg-violet-500/15 text-violet-400",
          },
          {
            label: "Artists",
            val: String(stats.uniqueArtists),
            sub: "all time",
            icon: Users,
            tone: "bg-rose-500/15 text-rose-400",
          },
          {
            label: "Day streak",
            val: String(stats.currentStreak),
            sub: stats.currentStreak === 1 ? "day in a row" : "days in a row",
            icon: Flame,
            tone: "bg-amber-500/15 text-amber-400",
          },
        ].map((kpi) => (
          <Card key={kpi.label}>
            <CardContent className="p-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">{kpi.label}</span>
                <div className={`flex h-7 w-7 items-center justify-center rounded-lg ${kpi.tone}`}>
                  <kpi.icon className="h-3.5 w-3.5" />
                </div>
              </div>
              <div>
                <p className="text-xl font-bold tabular-nums leading-tight">{kpi.val}</p>
                <p className="text-xs text-muted-foreground">{kpi.sub}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* 14-Day Listening Trend Area Graph */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <TrendingUp className="h-4 w-4 text-primary" />
            Last 14 days
          </CardTitle>
          <CardDescription>Songs played each day.</CardDescription>
        </CardHeader>
        <CardContent>
          <div ref={chartRef} className="w-full overflow-hidden">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="block h-36 w-full overflow-visible"
              role="img"
              aria-label="Songs played each day over the last 14 days"
            >
              <defs>
                <linearGradient id="glintTrendFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.42" />
                  <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              {/* Horizontal subtle grid lines */}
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
              {trendPoints.map((pt) => (
                <g key={pt.key}>
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={pt.plays > 0 ? 4 : 2.5}
                    fill={pt.plays > 0 ? "var(--primary)" : "var(--muted-foreground)"}
                    fillOpacity={pt.plays > 0 ? 1 : 0.35}
                  >
                    <title>{`${pt.label}: ${pt.plays} plays (${pt.minutes} min)`}</title>
                  </circle>
                </g>
              ))}
            </svg>
          </div>
          <div className="relative mt-1.5 h-4 text-xs text-muted-foreground">
            {[0, 4, 9, 13].map((i) => (
              <span key={i} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: trendPoints[i].x }}>
                {trendPoints[i].label}
              </span>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Hour of Day + Day of Week Graphs */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BarChart3 className="h-4 w-4 text-primary" />
              By hour
            </CardTitle>
            <CardDescription>{stats.totalPlays > 0 ? `You listen most around ${formatHour(stats.peakHour)}.` : "When you listen during the day."}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex h-28 items-end gap-1">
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
                        height: `${count === 0 ? 6 : Math.max(10, Math.round((count / stats.maxHour) * 100))}%`,
                        opacity: count === 0 ? 0.18 : 1,
                      }}
                    />
                  </div>
                );
              })}
            </div>
            <div className="mt-2 flex justify-between text-xs text-muted-foreground">
              <span>12 AM</span>
              <span>6 AM</span>
              <span>12 PM</span>
              <span>6 PM</span>
              <span>11 PM</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Calendar className="h-4 w-4 text-primary" />
              By day of the week
            </CardTitle>
            <CardDescription>Songs played on each day.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex h-28 items-end gap-2.5">
              {stats.byWeekday.map((count, idx) => (
                <div
                  key={DAY_LABELS[idx]}
                  className="flex flex-1 flex-col items-center justify-end h-full gap-1.5"
                  title={`${DAY_LABELS[idx]} — ${count} plays`}
                >
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {count > 0 ? count : ""}
                  </span>
                  <div className="w-full flex-1 flex items-end">
                    <div
                      className="w-full rounded-t-md bg-primary/80 transition-all"
                      style={{
                        height: `${count === 0 ? 8 : Math.max(12, Math.round((count / stats.maxWeekday) * 100))}%`,
                        opacity: count === 0 ? 0.18 : 1,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-2 flex justify-between text-xs font-medium text-muted-foreground">
              {DAY_LABELS.map((day) => (
                <span key={day} className="flex-1 text-center">
                  {day}
                </span>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Top Tracks & Top Artists */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Top songs</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {stats.topTracks.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Play a few songs to see your favorites here.
              </p>
            ) : (
              stats.topTracks.map((t, i) => (
                <div key={`${t.name}-${i}`} className="flex items-center gap-3">
                  <span className="w-5 text-xs font-semibold text-muted-foreground tabular-nums">
                    {i + 1}
                  </span>
                  <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-muted/50 flex items-center justify-center text-xs text-muted-foreground">
                    {t.albumArt ? (
                      <img src={t.albumArt} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <Disc3 className="h-4 w-4 opacity-50" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{t.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{t.artist}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="block text-xs font-semibold text-primary tabular-nums">
                      {t.count}×
                    </span>
                    <span className="block text-xs text-muted-foreground tabular-nums">
                      {Math.max(1, Math.round(t.totalMs / 60_000))}m
                    </span>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Top artists</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {stats.topArtists.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Play a few songs to see your artists here.
              </p>
            ) : (
              stats.topArtists.map(([artist, info], i) => {
                const share =
                  stats.totalPlays > 0 ? Math.round((info.count / stats.totalPlays) * 100) : 0;
                return (
                  <div key={artist} className="space-y-1">
                    <div className="flex justify-between gap-2 text-sm">
                      <span className="truncate font-medium">
                        {i + 1}. {artist}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {info.count} plays · {share}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{
                          width: `${Math.round((info.count / stats.topArtists[0][1].count) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recently Played */}
      {stats.recent.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recently played</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {stats.recent.map((item, idx) => (
              <div
                key={`${item.trackId}-${item.playedAt}-${idx}`}
                className="flex items-center gap-3 rounded-xl border border-border/50 bg-background/30 px-3 py-2"
              >
                <div className="h-8 w-8 shrink-0 overflow-hidden rounded-md bg-muted/50 flex items-center justify-center text-xs text-muted-foreground">
                  {item.albumArt ? (
                    <img src={item.albumArt} alt="" className="h-full w-full object-cover" />
                  ) : (
                    "♪"
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">{item.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{item.artist}</p>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {formatRelativeTime(item.playedAt)}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
      {history.length > 0 && (
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setConfirmClear(true)}>
            <Trash2 className="h-3.5 w-3.5" />
            Clear listening history
          </Button>
        </div>
      )}
      {reviewOpen && <YearReviewDialog onClose={() => setReviewOpen(false)} />}
      {confirmClear && (
        <ConfirmDialog
          title="Clear your listening history?"
          description="This deletes every play, streak and chart on this device. It can't be undone."
          action="Clear history"
          onConfirm={clearStats}
          onClose={() => setConfirmClear(false)}
        />
      )}
    </div>
  );
}
