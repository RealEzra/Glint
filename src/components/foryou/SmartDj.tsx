import { useMemo, useState } from "react";
import { Disc3, Heart, Infinity as Endless, ListEnd, ListPlus, Loader2, Play, RefreshCw, Shuffle, Sparkles, X } from "lucide-react";
import { EnergyCurve } from "@/components/foryou/EnergyCurve";
import { type Option, SuggestBox } from "@/components/foryou/SuggestBox";
import { SteerDj } from "@/components/foryou/SteerDj";
import { useTint, useTrackCover } from "@/components/foryou/tint";
import { LocalCover } from "@/components/library/LocalCover";
import { NameDialog } from "@/components/library/NameDialog";
import { useTrackFinder } from "@/components/library/useLibrary";
import { Button } from "@/components/ui/button";
import { allAnswers, suggest } from "@/lib/foryou/quiz";
import { ARCS, type Arc, type DjMinutes, type DjSong, planMinutes, wheelName } from "@/lib/foryou/smartDj";
import { shortLength } from "@/lib/foryou/weekRecap";
import { count } from "@/lib/history/yearReview";
import { buildArtists, buildGenres, normalizeText } from "@/lib/local/libraryIndex";
import type { LocalTrack } from "@/lib/local/types";
import { isMainWindow } from "@/lib/runtime";
import { cn, formatLength } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { type DjPlan, type DjStart, libraryCopy, useDjStore } from "@/store/djStore";
import { useForYouStore } from "@/store/forYouStore";
import { useLibraryStore } from "@/store/libraryStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

/** Blending needs some room. */
const BLEND_SECONDS = 6;
const LONG_AGO_MS = 120 * 86_400_000;

const LENGTHS: { minutes: DjMinutes; label: string }[] = [
  { minutes: 30, label: "30 min" },
  { minutes: 60, label: "1 hour" },
  { minutes: 120, label: "2 hours" },
  { minutes: null, label: "Endless" },
];

const PICKS = [
  { kind: "song", label: "A song" },
  { kind: "artist", label: "An artist" },
  { kind: "genre", label: "A genre" },
] as const;
type PickKind = (typeof PICKS)[number]["kind"];

/** A small drawing of how the energy moves. */
const ARC_LINES: Record<Arc, string> = {
  steady: "M2 11C10 8 14 14 22 11S34 9 38 11",
  build: "M2 19C14 18 24 13 38 3",
  wind: "M2 3C16 4 26 16 38 19",
  wave: "M2 11C8 -2 12 -2 20 11S32 24 38 11",
};

function Chip({ on, onClick, children, label }: { on: boolean; onClick: () => void; children: React.ReactNode; label?: string }) {
  return (
    <button type="button" aria-pressed={on} aria-label={label} onClick={onClick} className="fy-chip">
      {children}
    </button>
  );
}

const startName = (start: DjStart) => (start.kind === "song" ? start.label : start.kind === "artist" || start.kind === "genre" ? start.name : null);

/** Finds a song, artist or genre to begin with. */
function StartPicker({ kind, tracks, onPick }: { kind: PickKind; tracks: LocalTrack[]; onPick: (start: DjStart) => void }) {
  // Only made once someone looks for something, since a big library takes a moment
  const options = useMemo((): (Option & { search: string; start: DjStart })[] => {
    const playable = tracks.filter((t) => !t.missing);
    if (kind === "song") {
      return allAnswers(playable, "sound").map((a) => ({ ...a, start: { kind, path: a.track.path, label: a.label } }));
    }
    const groups = kind === "artist" ? buildArtists(playable) : buildGenres(playable);
    return groups
      .sort((a, b) => b.tracks.length - a.tracks.length)
      .map((g) => ({
        key: g.key,
        label: g.name,
        detail: count(g.tracks.length, "song"),
        search: normalizeText(g.name),
        start: { kind, name: g.name },
      }));
  }, [kind, tracks]);
  const name = PICKS.find((p) => p.kind === kind)!.label.toLowerCase();
  if (options.length === 0) return <p className="text-sm opacity-85">Your songs don't say {kind === "genre" ? "which genre they are" : "who made them"}.</p>;
  return (
    <SuggestBox
      key={kind}
      className="max-w-md"
      inputClass="fy-field"
      label={`Start with ${name}`}
      placeholder={kind === "song" ? "Type a song or artist" : `Type ${name}`}
      find={(typed) => (typed.trim() ? suggest(options, typed) : kind === "song" ? [] : options.slice(0, 5))}
      onPick={(o) => onPick(o.start)}
    />
  );
}

/** Offers blended songs once, after the first queue started. Only where Glint can blend them. */
function BlendOffer() {
  const asked = useForYouStore((s) => s.askedTransitions);
  const setAsked = useForYouStore((s) => s.setAskedTransitions);
  const localActive = usePlayerStore((s) => s.localActive);
  const blends = useAppStore((s) => s.transition === "auto" && s.crossfade > 0);
  if (asked || blends || !localActive || !isMainWindow()) return null;
  const turnOn = () => {
    const app = useAppStore.getState();
    app.setTransition("auto");
    if (app.crossfade === 0) app.setCrossfade(BLEND_SECONDS);
    setAsked();
    useMessageStore.getState().show("Songs now blend into each other. You can change this in Settings.");
  };
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white/14 px-4 py-3">
      <p className="min-w-52 flex-1 text-sm">Let Glint blend these songs into each other? It picks a transition that suits each pair.</p>
      <div className="flex gap-2">
        <button type="button" className="fy-button-soft" onClick={setAsked}>No thanks</button>
        <button type="button" className="fy-button" onClick={turnOn}>Turn on</button>
      </div>
    </div>
  );
}

function DjSetup({ tracks }: { tracks: LocalTrack[] }) {
  const { start, arc, minutes, busy, set, create } = useDjStore();
  const playing = usePlayerStore((s) => s.track);
  const finder = useTrackFinder();
  const now = useMemo(() => libraryCopy(playing, finder), [playing, finder]);
  const [picking, setPicking] = useState<PickKind | null>(null);
  const picked = startName(start);
  const lost = start.kind === "now" && !now;

  const choose = (next: DjStart) => {
    set({ start: next });
    setPicking(null);
  };

  return (
    <div className="flex flex-1 flex-col gap-7">
      <div className="space-y-2.5">
        <h3 className="fy-label">Start with</h3>
        <div className="flex flex-wrap gap-2">
          <Chip on={!picking && (start.kind === "surprise" || lost)} onClick={() => choose({ kind: "surprise" })}><Sparkles /> Surprise me</Chip>
          {now && (
            <Chip on={!picking && start.kind === "now"} onClick={() => choose({ kind: "now" })} label={`What's playing now: ${now.title}`}>
              <Disc3 /> <span className="max-w-44 truncate">{now.title}</span>
            </Chip>
          )}
          {PICKS.map(({ kind, label }) => {
            const on = picking ? picking === kind : start.kind === kind;
            return (
              <Chip key={kind} on={on} onClick={() => setPicking(picking === kind ? null : kind)}>
                <span className="max-w-52 truncate">{!picking && start.kind === kind && picked ? picked : label}</span>
              </Chip>
            );
          })}
        </div>
        {picking && <StartPicker kind={picking} tracks={tracks} onPick={choose} />}
      </div>

      <div className="grid max-w-3xl gap-5 sm:grid-cols-[1.35fr_1fr]">
        <div className="space-y-2.5">
          <h3 className="fy-label">Mood</h3>
          <div role="group" aria-label="Mood" className="grid grid-cols-4 gap-2">
            {ARCS.map((a) => (
              <button key={a.id} type="button" aria-pressed={arc === a.id} title={a.desc} onClick={() => set({ arc: a.id })} className="fy-arc">
                <svg aria-hidden viewBox="0 0 40 22" className="h-6 w-full max-w-14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d={ARC_LINES[a.id]} /></svg>
                <span className="truncate">{a.label}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-2.5">
          <h3 className="fy-label">Length</h3>
          <div role="group" aria-label="Length" className="flex flex-wrap gap-2">
            {LENGTHS.map((l) => (
              <Chip key={l.label} on={minutes === l.minutes} onClick={() => set({ minutes: l.minutes })}>
                {l.minutes === null && <Endless />} {l.label}
              </Chip>
            ))}
          </div>
        </div>
      </div>

      <button
        type="button"
        className="fy-button fy-button-big self-start"
        disabled={busy || picking !== null}
        onClick={() => {
          if (lost) set({ start: { kind: "surprise" } });
          void create();
        }}
      >
        {busy ? <Loader2 className="animate-spin" /> : <Sparkles />} Make my mix
      </button>
    </div>
  );
}

/** Why a song is in the mix, when there's something nice to say. */
function reasonFor(song: DjSong, now: number): string | null {
  if (song.plays === 0) return "Never played";
  if (now - song.last > LONG_AGO_MS) return `Not heard for ${Math.floor((now - song.last) / 86_400_000 / 30.5)} months`;
  return null;
}

function DjRow({ song, index, plan, playing, onSwap }: { song: DjSong; index: number; plan: DjPlan; playing: boolean; onSwap?: () => void }) {
  const { track, bpm, key, favorite } = song;
  const reason = index === 0 && plan.followsPlaying ? "Playing now" : reasonFor(song, plan.request.now);
  return (
    <li className={cn("flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-accent/50", playing && "bg-primary/10")} aria-current={playing || undefined}>
      <span className="hidden w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground sm:block">{index + 1}</span>
      <LocalCover track={track} className="list-cover h-11 w-11" />
      <div className="min-w-0 flex-1">
        <p className={cn("flex items-center gap-1.5 text-sm font-medium", playing && "text-primary")}>
          <span className="truncate">{track.title}</span>
          {favorite && <Heart aria-label="Favorite" className="h-3 w-3 shrink-0 fill-current text-primary" />}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {track.artist}{reason && <span> · {reason}</span>}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-1.5">
        {bpm !== null && <span className="fy-fact">{Math.round(bpm)} BPM</span>}
        {key !== null && (
          <span className="fy-fact" title={track.key ? `Key: ${track.key}` : "Key on the Camelot wheel"}>
            <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: `hsl(${(key % 12) * 30} 70% 55%)` }} />
            {wheelName(key)}
          </span>
        )}
      </div>
      <span className="hidden w-10 shrink-0 text-right text-xs tabular-nums text-muted-foreground sm:block">{formatLength(track.durationMs)}</span>
      {onSwap && (
        <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label={`Swap ${track.title} for another song`} title="Swap for another song" onClick={onSwap}>
          <Shuffle />
        </Button>
      )}
    </li>
  );
}

/** Says plainly how much the mix could go by. */
function knownText({ tempo, key, all }: DjPlan["known"]): string {
  const n = (v: number) => v.toLocaleString();
  if (tempo === all) return `All ${n(all)} songs have a known tempo${key === all ? " and key" : `, and ${n(key)} have a known key`}.`;
  if (tempo === 0) return `None of your ${n(all)} songs have a known tempo, so this mix goes by genre and by what you play.`;
  return `${n(tempo)} of your ${n(all)} songs have a known tempo, and ${n(key)} have a known key. For the others, Glint goes by genre.`;
}

function DjResult({ plan }: { plan: DjPlan }) {
  const { busy, running, create, swap, play, stopRunning } = useDjStore();
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const playingPath = usePlayerStore((s) => (s.localActive ? s.track?.queueUid : undefined));
  const [naming, setNaming] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const { songs, request } = plan;
  // An endless mix can hold a song twice, so what's still to come tells the place
  const byQueue = songs.length - usePlayerStore.getState().localUpNext().length;
  const playing = !plan.started ? -1 : songs[byQueue]?.track.path === playingPath ? byQueue : songs.findIndex((s) => s.track.path === playingPath);
  const endless = request.minutes === null;
  const short = !endless && planMinutes(songs) < request.minutes! - 5;
  const shown = showAll || songs.length <= 12 ? songs : songs.slice(0, 10);
  const arc = ARCS.find((a) => a.id === request.arc)!;

  return (
    <div className="space-y-4">
      <div className="space-y-4">
        <p className="text-sm">
          <strong className="font-semibold">{arc.label}</strong> · {count(songs.length, "song")} · {endless ? "goes on for as long as you listen" : shortLength(planMinutes(songs) * 60_000)}
        </p>
        <EnergyCurve songs={songs} playing={playing} />
        <div className="flex flex-wrap gap-2">
          {!plan.started && (
            <>
              <button type="button" className="fy-button" onClick={() => void play("now")}><Play className="fill-current" /> {plan.followsPlaying ? "Play after this song" : "Play"}</button>
              {!endless && <button type="button" className="fy-button-soft" onClick={() => void play("end")}><ListEnd /> Add to queue</button>}
            </>
          )}
          <button type="button" className="fy-button-soft" onClick={() => setNaming(true)}><ListPlus /> Save as playlist</button>
          <button type="button" className="fy-button-soft" disabled={busy} onClick={() => void create()}>
            <RefreshCw className={cn(busy && "animate-spin")} /> Another mix
          </button>
          {running && <button type="button" className="fy-button-soft" onClick={stopRunning}><X /> Stop adding songs</button>}
        </div>
        {running && <p role="status" className="text-sm opacity-85">Glint adds more songs before the queue runs out.</p>}
        {plan.started && <SteerDj className="max-w-md rounded-2xl bg-card p-3 text-card-foreground" />}
        {plan.started && <BlendOffer />}
      </div>

      <div className="space-y-2 rounded-2xl bg-card p-2 text-card-foreground sm:p-3">
        <ol aria-label="Planned songs" className="grid">
          {shown.map((song, i) => (
            <DjRow
              key={`${song.track.path}-${i}`}
              song={song}
              index={i}
              plan={plan}
              playing={i === playing}
              onSwap={plan.started || (i === 0 && plan.followsPlaying) ? undefined : () => swap(i)}
            />
          ))}
        </ol>
        {shown.length < songs.length && (
          <Button variant="ghost" size="sm" className="w-full" onClick={() => setShowAll(true)}>Show all {songs.length} songs</Button>
        )}
        <p className="px-2 pb-1 text-xs text-muted-foreground">
          {short && "Your library has no more songs that fit, so this mix is shorter. "}
          {knownText(plan.known)}
        </p>
      </div>

      {naming && (
        <NameDialog
          title="Save as playlist"
          initial={`${arc.label} mix`}
          action="Save"
          onSubmit={(name) => createPlaylist(name, songs.map((s) => s.track)) && useMessageStore.getState().show(`Saved as “${name}”`)}
          onClose={() => setNaming(false)}
        />
      )}
    </div>
  );
}

/** Plans a queue that flows from song to song. */
export function SmartDj({ tracks }: { tracks: LocalTrack[] }) {
  const plan = useDjStore((s) => s.plan);
  const close = useDjStore((s) => s.close);
  const tint = useTint(useTrackCover(plan?.songs[0]?.track), "violet");
  const ready = plan !== null && plan.songs.length > 0;
  return (
    <section aria-labelledby="fy-dj" className="fy-card flex flex-col gap-5 p-5 sm:p-7" style={tint}>
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 id="fy-dj" className="text-2xl font-bold tracking-tight sm:text-3xl">Smart DJ</h2>
          <p className="max-w-prose text-sm opacity-85">
            {ready ? "Each song is picked to follow the one before it, by tempo, key and mood." : "A mix from your own library, where every song leads into the next."}
          </p>
        </div>
        {ready && <button type="button" className="fy-button-soft" onClick={close}><X /> Start over</button>}
      </div>
      {plan && !ready && <p role="status" className="text-sm">Glint found no songs for this mix. Try another start.</p>}
      {ready ? <DjResult key={plan.request.seed} plan={plan} /> : <DjSetup tracks={tracks} />}
    </section>
  );
}
