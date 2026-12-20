import { useMemo } from "react";
import { BarChart3, Clock, Flame, Music, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useExtrasStore } from "@/store/extrasStore";

export function StatsView() {
  const history = useExtrasStore((s) => s.listeningHistory);
  const clearStats = useExtrasStore((s) => s.clearStats);

  const stats = useMemo(() => {
    const totalMinutes = Math.round(history.reduce((sum, h) => sum + h.durationMs, 0) / 60_000);
    const trackCounts = new Map<string, { name: string; artist: string; albumArt?: string; count: number }>();
    const artistCounts = new Map<string, number>();
    const byHour = new Array<number>(24).fill(0);
    const activeDays = new Set<string>();

    for (const item of history) {
      const ex = trackCounts.get(item.trackId);
      if (ex) ex.count++;
      else trackCounts.set(item.trackId, { name: item.name, artist: item.artist, albumArt: item.albumArt, count: 1 });
      artistCounts.set(item.artist, (artistCounts.get(item.artist) ?? 0) + 1);
      const d = new Date(item.playedAt);
      byHour[d.getHours()]++;
      activeDays.add(d.toISOString().slice(0, 10));
    }

    return {
      totalMinutes,
      totalPlays: history.length,
      uniqueArtists: artistCounts.size,
      activeDaysCount: activeDays.size,
      topTracks: Array.from(trackCounts.values()).sort((a, b) => b.count - a.count).slice(0, 8),
      topArtists: Array.from(artistCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8),
      byHour,
      maxHour: Math.max(1, ...byHour),
    };
  }, [history]);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Wrapped Anytime</h1>
          <p className="text-sm text-muted-foreground">100% local listening stats — zero API calls.</p>
        </div>
        {history.length > 0 && (
          <Button variant="outline" size="sm" onClick={clearStats}>
            <Trash2 className="h-3.5 w-3.5" />
            Clear Local History
          </Button>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: "Minutes Listened", val: stats.totalMinutes, icon: Clock, tone: "bg-primary/15 text-primary" },
          { label: "Tracks Played", val: stats.totalPlays, icon: Music, tone: "bg-violet-500/15 text-violet-400" },
          { label: "Unique Artists", val: stats.uniqueArtists, icon: Users, tone: "bg-rose-500/15 text-rose-400" },
          { label: "Active Days", val: stats.activeDaysCount, icon: Flame, tone: "bg-amber-500/15 text-amber-400" },
        ].map((kpi) => (
          <Card key={kpi.label}>
            <CardContent className="p-4 flex items-center gap-3">
              <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${kpi.tone}`}>
                <kpi.icon className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xl font-bold tabular-nums">{kpi.val}</p>
                <p className="text-xs text-muted-foreground">{kpi.label}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <BarChart3 className="h-4 w-4 text-primary" />
            Listening Activity by Hour
          </CardTitle>
          <CardDescription>When you listen most throughout the day.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex h-28 items-end gap-1">
            {stats.byHour.map((count, hour) => (
              <div key={hour} className="flex flex-1 flex-col items-center justify-end h-full" title={`${hour}:00 — ${count} plays`}>
                <div className="w-full rounded-t-sm bg-primary/75" style={{ height: `${count === 0 ? 6 : Math.max(8, Math.round((count / stats.maxHour) * 100))}%`, opacity: count === 0 ? 0.2 : 1 }} />
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-between text-[10px] text-muted-foreground">
            <span>12 AM</span><span>6 AM</span><span>12 PM</span><span>6 PM</span><span>11 PM</span>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle className="text-base">Top Tracks</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {stats.topTracks.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">Listen to a few tracks to populate.</p>
            ) : (
              stats.topTracks.map((t, i) => (
                <div key={`${t.name}-${i}`} className="flex items-center gap-3">
                  <span className="w-5 text-xs font-semibold text-muted-foreground">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{t.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{t.artist}</p>
                  </div>
                  <span className="text-xs font-medium text-primary tabular-nums">{t.count}×</span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Top Artists</CardTitle></CardHeader>
          <CardContent className="space-y-2.5">
            {stats.topArtists.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">No plays recorded yet.</p>
            ) : (
              stats.topArtists.map(([artist, count], i) => (
                <div key={artist} className="space-y-1">
                  <div className="flex justify-between text-sm">
                    <span className="truncate font-medium">{i + 1}. {artist}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">{count} plays</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round((count / stats.topArtists[0][1]) * 100)}%` }} />
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
