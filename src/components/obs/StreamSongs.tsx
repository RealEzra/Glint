import { useMemo, useState } from "react";
import { Copy, Download, Play, Square, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localDayKey } from "@/lib/history/types";
import { saveFile } from "@/lib/saveFile";
import { songsAsCsv, songsAsText, songsPlayed } from "@/lib/stream/session";
import { cn, formatDuration } from "@/lib/utils";
import { useExtrasStore } from "@/store/extrasStore";
import { useMessageStore } from "@/store/messageStore";
import { useStreamStore } from "@/store/streamStore";

const DAY = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** The songs of each stream, for video descriptions. */
export function StreamSongs() {
  const { sessions, startStream, endStream, forgetStream } = useStreamStore();
  const history = useExtrasStore((s) => s.listeningHistory);
  const show = useMessageStore((s) => s.show);
  const [chosen, setChosen] = useState<number | null>(null);
  const [message, setMessage] = useState("");

  const running = sessions[0]?.endedAt === null;
  const session = sessions.find((s) => s.startedAt === chosen) ?? sessions[0];
  const songs = useMemo(() => (session ? songsPlayed(session, history) : []), [session, history]);

  const remove = () => {
    const undo = forgetStream(session.startedAt);
    setChosen(null);
    setMessage("");
    show("Deleted the stream's list", { undo });
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(songsAsText(songs));
      setMessage("Copied the list.");
    } catch {
      setMessage("Couldn't copy the list. Try again.");
    }
  };
  const save = async (kind: "txt" | "csv") => {
    try {
      const name = `Stream songs ${localDayKey(new Date(session.startedAt))}.${kind}`;
      if (await saveFile(name, kind === "txt" ? songsAsText(songs) + "\n" : songsAsCsv(songs))) setMessage("Saved the list.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle id="setting-stream-songs" className="text-base">Songs played on stream</CardTitle>
          {running ? (
            <Button variant="outline" size="sm" className="shrink-0" onClick={endStream}><Square /> End stream</Button>
          ) : (
            <Button
              size="sm"
              className="shrink-0"
              onClick={() => {
                startStream();
                setChosen(null);
              }}
            >
              <Play /> Start stream
            </Button>
          )}
        </div>
        <CardDescription>
          Press Start when you go live, and Glint lists what plays from any app, with times for your video description. A song counts after 20 seconds. The list comes
          from your listening history, so clearing that empties it.
        </CardDescription>
      </CardHeader>
      {session && (
        <CardContent className="space-y-3">
          {sessions.length > 1 && (
            <div role="group" aria-label="Streams" className="flex gap-1.5 overflow-x-auto pb-1">
              {sessions.map((s) => (
                <button
                  key={s.startedAt}
                  type="button"
                  aria-pressed={s === session}
                  onClick={() => setChosen(s.startedAt)}
                  className={cn(
                    "shrink-0 cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium",
                    s === session ? "border-primary bg-primary/15" : "border-border/70 text-muted-foreground hover:bg-accent"
                  )}
                >
                  {s.endedAt === null ? "Now" : DAY.format(s.startedAt)}
                </button>
              ))}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {session.endedAt === null ? "Running since" : "Started"} {DAY.format(session.startedAt)}
          </p>
          {songs.length > 0 ? (
            <ol className="max-h-72 space-y-1 overflow-y-auto rounded-xl border px-3 py-2 text-sm">
              {songs.map((s) => (
                <li key={s.playedAt} className="flex gap-3">
                  <span className="w-14 shrink-0 text-right tabular-nums text-muted-foreground">{formatDuration(s.atMs)}</span>
                  <span className="min-w-0 truncate">{s.title} <span className="text-muted-foreground">· {s.artist}</span></span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">No songs yet.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={songs.length === 0} onClick={() => void copy()}><Copy /> Copy as text</Button>
            <Button variant="outline" size="sm" disabled={songs.length === 0} onClick={() => void save("txt")}><Download /> Save .txt</Button>
            <Button variant="outline" size="sm" disabled={songs.length === 0} onClick={() => void save("csv")}><Download /> Save .csv</Button>
            {session.endedAt !== null && <Button variant="ghost" size="sm" onClick={remove}><Trash2 /> Delete</Button>}
          </div>
          <p role="status" className="text-xs text-muted-foreground empty:hidden">{message}</p>
        </CardContent>
      )}
    </Card>
  );
}
