/** What Glint holds in its hands right now. Only to read: changing it here would make a state that Glint never has. */
import { devFacts } from "@/lib/dev/facts";
import { redact } from "@/lib/dev/redact";
import { currentBeat, useEstimatedBpm } from "@/lib/audio/beatSync";
import { useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import { calendarNow, isCalendarMoved } from "@/lib/clock";
import { useAlarmStore } from "@/store/alarmStore";
import { useAppStore } from "@/store/appStore";
import { useEffectsStore } from "@/store/effectsStore";
import { useExtrasStore } from "@/store/extrasStore";
import { useJamStore } from "@/store/jamStore";
import { useLibraryStore } from "@/store/libraryStore";
import { usePlayerStore } from "@/store/playerStore";
import { useServerStore } from "@/store/serverStore";
import { useStreamStore } from "@/store/streamStore";
import { useTapeStore } from "@/store/tapeStore";

/** What a store holds, without the functions that change it. */
function values(state: object, without: readonly string[] = []): Record<string, unknown> {
  return Object.fromEntries(Object.entries(state).filter(([name, value]) => typeof value !== "function" && !without.includes(name)));
}

const LISTS = ["queue", "previousTracks", "computerLyrics"];

/** Each part has a name to show. Numbers stand in for lists that are too long to read. */
export function readState(): Record<string, unknown> {
  const player = usePlayerStore.getState();
  const { page: _, ...app } = { page: null, ...values(useAppStore.getState(), ["customVisualizers"]) };
  const library = useLibraryStore.getState();
  const extras = useExtrasStore.getState();
  const jam = useJamStore.getState();
  const tape = useTapeStore.getState();
  const stream = useStreamStore.getState();
  const queue = player.localActive ? player.localUpNext() : player.queue;
  return redact({
    Player: { ...values(player, LISTS), positionNow: Math.round(player.progressMs + (player.isPlaying ? (Date.now() - player.progressUpdatedAt) * player.speed : 0)) },
    "Up next": { songs: queue.length, next: queue.slice(0, 20), before: player.previousTracks.length },
    Lyrics: devFacts.lyrics ?? null,
    Effects: values(useEffectsStore.getState()),
    Jam: jam.phase === "off" ? { phase: jam.phase, problem: jam.problem, lost: jam.lost } : { ...values(jam, ["before", "reactions"]), position: jam.position() },
    Mixtape: { deck: tape.deck, auto: tape.auto, tape: tape.tapes.find((t) => t.id === tape.deck?.id) ?? null, tapes: tape.tapes.length },
    Sound: { ...values(useAudioVisualizerStore.getState()), bpm: useEstimatedBpm.getState().bpm, beat: currentBeat() },
    Library: { status: library.status, error: library.error, folders: library.folders, songs: library.tracks.length, hidden: library.hiddenTracks.length, missing: library.tracks.filter((t) => t.missing).length, favorites: library.favorites.length, playlists: library.playlists.length },
    History: { plays: extras.listeningHistory.length, leftOut: extras.leftOutPlays.length, loaded: extras.historyLoaded, error: extras.historyError, newest: extras.listeningHistory[extras.listeningHistory.length - 1] ?? null },
    "Alarm and timers": { ...values(useAlarmStore.getState()), sleepEndsAt: extras.sleepEndsAt, sleepEndOfTrack: extras.sleepEndOfTrack, pomodoroRunning: extras.pomodoroRunning, pomodoroRemainingSec: extras.pomodoroRemainingSec },
    "Music server": values(useServerStore.getState()),
    "Song requests": { rules: stream.rules, requests: stream.requests },
    Calendar: { shows: calendarNow().toString(), madeUp: isCalendarMoved() },
    Settings: app,
  }) as Record<string, unknown>;
}
