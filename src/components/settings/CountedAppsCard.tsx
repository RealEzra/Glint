import { useMemo } from "react";
import { ListChecks } from "lucide-react";
import { SwitchRow } from "@/components/settings/controls";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { playingApp, seenApps } from "@/lib/history/countedApps";
import { useExtrasStore } from "@/store/extrasStore";
import { usePlayerStore } from "@/store/playerStore";

/** A switch for every app that played something so far. */
export function CountedAppsCard() {
  const counted = useExtrasStore((s) => s.listeningHistory);
  const leftOut = useExtrasStore((s) => s.leftOutPlays);
  const ignored = useExtrasStore((s) => s.ignoredApps);
  const setAppCounts = useExtrasStore((s) => s.setAppCounts);
  const playing = usePlayerStore((s) => (s.track ? playingApp(s.sourceLabel) : undefined));
  const apps = useMemo(() => seenApps([...counted, ...leftOut], ignored, playing), [counted, leftOut, ignored, playing]);

  return (
    <SettingsCard
      icon={ListChecks}
      title="Apps that count"
      desc="Turn an app off, and Glint no longer keeps its plays or shares them with ListenBrainz and Discord. Its earlier plays leave Stats and For you until you turn it on again."
    >
      <p id="setting-counted-apps" className={apps.length > 0 ? "text-xs text-muted-foreground" : "text-sm text-muted-foreground"}>
        {apps.length > 0 ? "A browser is one app, so its music and its videos go together." : "Apps appear here once you've played something in them."}
      </p>
      {apps.map(({ name, plays, counts }) => (
        <SwitchRow
          key={name}
          label={name}
          desc={plays === 0 ? undefined : `${plays.toLocaleString()} ${plays === 1 ? "play" : "plays"}`}
          checked={counts}
          onChange={(on) => setAppCounts(name, on)}
        />
      ))}
    </SettingsCard>
  );
}
