import type { ListeningRecord } from "@/lib/history/types";

/** Soloist names the speaker it plays on, but it's still one app. */
export const appOf = (source: string | undefined): string | undefined => (source?.startsWith("Soloist (") ? "Spotify Soloist" : source?.trim() || undefined);

export const countsFrom = (source: string | undefined, ignored: readonly string[]): boolean => {
  const app = appOf(source);
  return !app || !ignored.includes(app);
};

/** Plays from apps that don't count are kept apart, so they're back when the app counts again. */
export function splitPlays(plays: ListeningRecord[], ignored: readonly string[]): { counted: ListeningRecord[]; leftOut: ListeningRecord[] } {
  if (ignored.length === 0) return { counted: plays, leftOut: [] };
  const counted: ListeningRecord[] = [];
  const leftOut: ListeningRecord[] = [];
  for (const play of plays) (countsFrom(play.source, ignored) ? counted : leftOut).push(play);
  return { counted, leftOut };
}

export interface SeenApp {
  name: string;
  plays: number;
  counts: boolean;
}

/** Every app with plays, the one that's playing now, and the ones that were turned off. Most plays first. */
export function seenApps(plays: Iterable<ListeningRecord>, ignored: readonly string[], playing?: string): SeenApp[] {
  const apps = new Map<string, number>([...ignored, appOf(playing)].flatMap((app) => (app ? [[app, 0]] : [])));
  for (const { source } of plays) {
    const app = appOf(source);
    if (app) apps.set(app, (apps.get(app) ?? 0) + 1);
  }
  return [...apps].map(([name, count]) => ({ name, plays: count, counts: !ignored.includes(name) })).sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name));
}

/** What the player says while nothing plays. */
const NO_APP = new Set(["Waiting for media...", "Listening for OS Media...", "Browser Preview", "Media Access Needed"]);

/** The app's name from the player's label, or nothing while no app plays. */
export function playingApp(label: string | undefined): string | undefined {
  const name = label?.trim();
  return name && !NO_APP.has(name) ? name : undefined;
}
