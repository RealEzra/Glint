/** What a song did on an evening from the history, for when that evening plays again. */
import type { Sitting } from "@/lib/history/evenings";
import { formatDuration } from "@/lib/utils";

/** Half a song isn't a skip yet, since many songs fade out early. */
const SKIPPED = 0.5;

const clock = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const songOf = ({ name, artist }: { name: string; artist: string }) => `${name}\n${artist}`.toLowerCase();
const times = (n: number) => (n === 2 ? "twice" : `${n} times`);

/** The time it was, and whether it came more than once or was skipped. One for each play. */
export function eveningNotes({ plays }: Sitting): { title: string; text: string }[] {
  const counts = new Map<string, number>();
  for (const play of plays) counts.set(songOf(play), (counts.get(songOf(play)) ?? 0) + 1);
  const seen = new Map<string, number>();
  return plays.map((play) => {
    const key = songOf(play);
    const all = counts.get(key)!;
    const nth = (seen.get(key) ?? 0) + 1;
    seen.set(key, nth);
    const facts = [
      all > 1 && (nth === 1 ? `You played it ${times(all)} that night.` : "You played it once more."),
      play.listenedMs !== undefined && play.durationMs > 0 && play.listenedMs < play.durationMs * SKIPPED && `You skipped it after ${formatDuration(play.listenedMs)}.`,
    ];
    return { title: `It was ${clock(play.playedAt)}`, text: facts.filter(Boolean).join(" ") };
  });
}

/** Names of songs, each once. */
export const songNames = (plays: Sitting["plays"]): string[] => [...new Map(plays.map((p) => [songOf(p), `${p.name} by ${p.artist}`])).values()];
