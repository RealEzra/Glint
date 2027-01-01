import { AudioWaveform, Pause, Play } from "lucide-react";
import { SettingRow } from "@/components/settings/controls";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { Button } from "@/components/ui/button";
import { hasDesktopPages, isDemoMode } from "@/lib/runtime";
import { useLibraryStore } from "@/store/libraryStore";
import { songsLeft, useMeasureStore } from "@/store/measureStore";

/** Finding the tempo and loudness of songs whose files don't say. Android plays files outside of the page, so it's only on desktop. */
export function MeasureCard() {
  return hasDesktopPages() || isDemoMode() ? <Measure /> : null;
}

const count = (songs: number) => `${songs.toLocaleString()} ${songs === 1 ? "song" : "songs"}`;

function Measure() {
  const { running, done, total, start, stop } = useMeasureStore();
  const tracks = useLibraryStore((s) => s.tracks);
  const left = running ? total - done : songsLeft(tracks).length;
  const status = running
    ? total > 0 ? `${done.toLocaleString()} of ${count(total)}` : "Getting ready..."
    : tracks.length === 0 ? "Add music to your library first."
    : left === 0 ? "Glint knows all of your songs."
    : `${count(left)} to go.`;
  return (
    <SettingsCard icon={AudioWaveform} title="Get to know your songs">
      <SettingRow
        id="setting-measure"
        label="Find BPM and loudness"
        desc="Glint listens through each song once, much faster than it plays. After that, Smart DJ, blending on the beat and even volume also work for songs whose files don't say. Your files stay as they are."
      >
        {running ? (
          <Button variant="outline" size="sm" className="shrink-0" onClick={stop}><Pause /> Stop</Button>
        ) : (
          <Button size="sm" className="shrink-0" disabled={left === 0} onClick={() => void start()}><Play /> Start</Button>
        )}
      </SettingRow>
      <div className="space-y-2">
        {running && total > 0 && (
          <div role="progressbar" aria-label="Songs measured" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} className="h-1.5 overflow-hidden rounded-full bg-foreground/15">
            <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${(done / total) * 100}%` }} />
          </div>
        )}
        <p className="text-xs tabular-nums text-muted-foreground">{status}{running && " You can keep listening, and stop at any time."}</p>
      </div>
    </SettingsCard>
  );
}
