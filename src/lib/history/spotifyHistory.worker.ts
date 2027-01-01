import { readSpotifyFiles, type SpotifyHistory, type SpotifyPlay } from "@/lib/history/spotifyHistory";

export type SpotifyAnswer = { done: number; total: number } | { part: SpotifyPlay[] } | { history: SpotifyHistory } | { error: string };

/** Unpacking many plays at once would make the app stand still for a moment. */
const PART = 5000;

const answer = (message: SpotifyAnswer) => self.postMessage(message);

self.onmessage = ({ data }: MessageEvent<File[]>) => {
  readSpotifyFiles(data, (done, total) => answer({ done, total })).then(
    ({ plays, ...rest }) => {
      for (let i = 0; i < plays.length; i += PART) answer({ part: plays.slice(i, i + PART) });
      answer({ history: { ...rest, plays: [] } });
    },
    (e) => answer({ error: e instanceof Error ? e.message : String(e) })
  );
};
