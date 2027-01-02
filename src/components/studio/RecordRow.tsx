import { useEffect, useRef, useState } from "react";
import { Circle, Pause, Play, Save, Square, Trash2 } from "lucide-react";
import { useSongPlays } from "@/components/studio/useSongPlays";
import { playThrough } from "@/lib/local/outlets";
import { saveFile } from "@/lib/saveFile";
import { SOON_SECONDS, type Take, useRecorder } from "@/lib/studio/recorder";
import { useStudioStore } from "@/lib/studio/studioStore";
import { formatDuration } from "@/lib/utils";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

/** How long it has been recording. */
function Clock({ since }: { since: number }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, (now - since) / 1000);
  return (
    <>
      <span className="studio-recorded"><i aria-hidden />{formatDuration(seconds * 1000)}</span>
      {seconds >= SOON_SECONDS && <span role="status" className="text-xs text-muted-foreground">Ends at 5:00</span>}
    </>
  );
}

const stamp = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}.${String(d.getMinutes()).padStart(2, "0")}`;

/** What was recorded last. */
function LastTake({ take }: { take: Take }) {
  const [playing, setPlaying] = useState(false);
  const [saving, setSaving] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const player = new Audio(take.url);
    const forget = playThrough(player);
    player.onplay = () => setPlaying(true);
    player.onpause = () => setPlaying(false);
    audio.current = player;
    return () => {
      player.pause();
      forget();
    };
  }, [take]);
  const save = async () => {
    setSaving(true);
    try {
      if (await saveFile(`Keys ${stamp(new Date())}.wav`, take.file)) useMessageStore.getState().show("Saved the recording");
    } catch (e) {
      useMessageStore.getState().showError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <button
        type="button"
        className="studio-key"
        onClick={() => {
          if (playing) return audio.current?.pause();
          void audio.current?.play().catch(() => useMessageStore.getState().showError("The recording couldn't be played."));
        }}
      >
        {playing ? <Pause aria-hidden /> : <Play aria-hidden />} {playing ? "Pause" : "Play"} {formatDuration(take.seconds * 1000)}
      </button>
      <button type="button" className="studio-key" disabled={saving} title="As a sound file (WAV)" onClick={() => void save()}><Save aria-hidden /> Save</button>
      <button type="button" className="studio-key" onClick={() => useMessageStore.getState().show("Deleted the recording", { undo: useRecorder.getState().throwAway() })}><Trash2 aria-hidden /> Throw away</button>
    </>
  );
}

/** Records everything that's played in Keys. */
export function RecordRow() {
  const { state, since, take, withSong, start, stop } = useRecorder();
  const { keysWithSong, change } = useStudioStore();
  const plays = useSongPlays();
  const recording = state === "recording";
  const begin = () => {
    const along = usePlayerStore.getState().along();
    if (along) void start(along, plays && keysWithSong);
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span aria-hidden className="studio-engraved">Recording</span>
      <button type="button" className="studio-key studio-record" data-on={recording || undefined} aria-pressed={recording} disabled={state === "starting" || state === "ending"} title={recording ? "Press to end it" : take ? "Starts a new recording in place of the last one" : "Records everything you play here, for up to 5 minutes"} onClick={() => (recording ? void stop() : begin())}>
        {recording ? <Square aria-hidden /> : <Circle aria-hidden />} {recording ? "Stop" : "Record"}
      </button>
      {recording && <Clock since={since} />}
      {recording && withSong && <span className="text-xs text-muted-foreground">with the song</span>}
      {!recording && plays && (
        <div role="group" aria-label="What to record" className="flex gap-1.5">
          <button type="button" className="studio-key" aria-pressed={!keysWithSong} onClick={() => change({ keysWithSong: false })}>Only me</button>
          <button type="button" className="studio-key" aria-pressed={keysWithSong} title="Only for yourself, unless you have the rights to the song" onClick={() => change({ keysWithSong: true })}>With the song</button>
        </div>
      )}
      {take && state === "off" && <LastTake take={take} />}
    </div>
  );
}
