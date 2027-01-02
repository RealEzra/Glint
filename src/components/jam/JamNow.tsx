import { useEffect, useState } from "react";
import { ExternalLink, Pause, Play, Plus, SkipForward, ThumbsDown } from "lucide-react";
import { JamCover } from "@/components/jam/JamCover";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { lengthNote } from "@/lib/jam/pickMany";
import { type JamSong, REACTIONS } from "@/lib/jam/protocol";
import { openExternalUrl } from "@/lib/runtime";
import { cn, formatDuration } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { useEffectsStore } from "@/store/effectsStore";
import { hasControls, SOURCE_NAMES, useJamStore } from "@/store/jamStore";
import { usePlayerStore } from "@/store/playerStore";

const spotifyPage = ({ spotify, title, artist }: JamSong) =>
  spotify ? `https://open.spotify.com/track/${spotify}` : `https://open.spotify.com/search/${encodeURIComponent(`${title} ${artist}`)}`;

/** Where the Jam is, also for people who don't have the song. Only this redraws as time passes. */
function JamProgress({ durationMs }: { durationMs: number }) {
  const position = useJamStore((s) => s.position);
  const [ms, setMs] = useState(position);
  useEffect(() => {
    setMs(position());
    const timer = window.setInterval(() => setMs(position()), 500);
    return () => window.clearInterval(timer);
  }, [position]);
  return (
    <div className="flex items-center gap-3 text-xs tabular-nums text-muted-foreground">
      <span>{formatDuration(ms)}</span>
      <div aria-hidden className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
        <div className="jam-progress h-full rounded-full bg-primary" style={{ transform: `scaleX(${Math.min(1, ms / durationMs)})` }} />
      </div>
      <span>{formatDuration(durationMs)}</span>
    </div>
  );
}

/** What this person's own player does, and how to get back when it's not with the others. */
function OwnStatus({ song }: { song: JamSong }) {
  const { has, source, following } = useJamStore((s) => s.follow);
  const paused = useJamStore((s) => s.now?.playing === false);
  const rejoin = useJamStore((s) => s.rejoin);
  const speed = usePlayerStore((s) => s.speed);
  const ownMs = usePlayerStore((s) => s.track?.durationMs ?? 0);
  const row = "flex flex-wrap items-center gap-x-3 gap-y-2 text-sm";
  if (following !== "jam") {
    return (
      <div className={row}>
        <span>{following === "own" ? "You're playing something else." : "You paused. The others play on."}</span>
        <Button size="sm" onClick={rejoin}>{following === "own" ? "Back to the Jam" : "Catch up"}</Button>
      </div>
    );
  }
  if (has === "looking") return <p className={cn(row, "text-muted-foreground")}>Looking for your copy…</p>;
  if (has === "no") {
    return (
      <div className={row}>
        <span>You don't have this song. Play it in Spotify to listen along, or wait for the next one you have.</span>
        <Button variant="outline" size="sm" onClick={() => void openExternalUrl(spotifyPage(song))}><ExternalLink /> Find on Spotify</Button>
      </div>
    );
  }
  if (speed !== 1 && !paused) {
    const normal = () => {
      useAppStore.getState().setPlaybackSpeed(1);
      useEffectsStore.getState().setEffects({ tempo: 1 });
    };
    return (
      <div className={row}>
        <span>At {Math.round(speed * 100) / 100}× speed you drift away from the others.</span>
        <Button variant="outline" size="sm" onClick={normal}>Normal speed</Button>
      </div>
    );
  }
  // Without tags only the file's name says what it is, and people export a song again under the same one
  const other = !song.artist && has === "yes" ? lengthNote(ownMs, song.durationMs) : null;
  return <p className={cn(row, "text-muted-foreground")}>{other ?? (paused ? "Paused for everyone" : `Together with the others, from ${SOURCE_NAMES[source ?? "library"]}`)}</p>;
}

function Reactions() {
  const react = useJamStore((s) => s.react);
  return (
    <div role="group" aria-label="Send a reaction" className="flex flex-wrap gap-1">
      {REACTIONS.map((r) => (
        <button
          key={r}
          type="button"
          aria-label={`Send ${r}`}
          onClick={() => react(r)}
          className="jam-react flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-xl hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {r}
        </button>
      ))}
    </div>
  );
}

export function JamNow({ onAdd }: { onAdd: (() => void) | null }) {
  const now = useJamStore((s) => s.now);
  const controls = useJamStore(hasControls);
  const votes = useJamStore((s) => s.votes);
  const needed = useJamStore((s) => s.votesNeeded);
  const voted = useJamStore((s) => s.votes.includes(s.you ?? 0));
  const { send, skip, vote } = useJamStore.getState();

  if (!now) {
    return (
      <Card className="flex flex-col items-center gap-3 px-6 py-12 text-center">
        <p className="font-medium">Nothing is playing yet</p>
        <p className="text-sm text-muted-foreground">{onAdd ? "The first song you add starts right away, for everyone." : "The host adds the songs in this Jam."}</p>
        {onAdd && <Button onClick={onAdd}><Plus /> Add a song</Button>}
        <Reactions />
      </Card>
    );
  }
  const { song, playing } = now;
  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div className="flex min-w-0 gap-4 sm:gap-5">
        <JamCover key={song.id} song={song} large className="jam-now-cover h-24 w-24 rounded-xl text-2xl sm:h-36 sm:w-36" />
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-1">
          <h2 className="line-clamp-2 break-words text-xl font-bold leading-tight tracking-tight sm:text-2xl">{song.title}</h2>
          <p className="truncate text-sm text-muted-foreground">{song.artist || "Unknown artist"}</p>
          <p className="truncate text-xs text-muted-foreground">Added by {song.byName}</p>
        </div>
      </div>
      <JamProgress durationMs={song.durationMs} />
      <OwnStatus song={song} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {controls && (
            <>
              <Button size="sm" onClick={() => send({ type: "playing", on: !playing })}>{playing ? <><Pause /> Pause for everyone</> : <><Play /> Play for everyone</>}</Button>
              <Button variant="outline" size="sm" onClick={skip}><SkipForward /> Skip</Button>
            </>
          )}
          {/* With the controls there's no need to ask, but it still shows what the others want */}
          {(!controls || votes.length > 0) && (
            <Button variant={voted ? "secondary" : "outline"} size="sm" aria-pressed={voted} onClick={vote}>
              <ThumbsDown /> Vote to skip <span className="tabular-nums">{votes.length}/{needed}</span>
            </Button>
          )}
        </div>
        <Reactions />
      </div>
    </Card>
  );
}
