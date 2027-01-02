import { type CSSProperties, type KeyboardEvent, type PointerEvent, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowLeftToLine, ArrowRightToLine, Disc3, Link2, ListMusic, Pause, Play } from "lucide-react";
import { LocalCover } from "@/components/library/LocalCover";
import { DeckBunny, useDeckBunnies } from "@/components/party/DeckBunnies";
import { LunaAtFader } from "@/components/party/LunaAtFader";
import { VinylRecord } from "@/components/shared/VinylRecord";
import { Knob, sliderSteps } from "@/components/studio/Knob";
import { useSoundControls } from "@/components/studio/useSoundControls";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { isDemoSilent } from "@/lib/demo/demoSound";
import { loadLocalCover } from "@/lib/local/covers";
import { scratchSound } from "@/lib/local/scratch";
import { type DecksView as View, type DeckView, type Side, TONE_RANGE, type TwoDecks } from "@/lib/local/twoDecks";
import type { LocalTrack } from "@/lib/local/types";
import type { BunnyMood } from "@/lib/party/deckBunnies";
import { buildSearchIndex, searchLibrary } from "@/lib/search";
import { followColors } from "@/lib/studio/ink";
import { formatDuration } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { useLibraryStore } from "@/store/libraryStore";
import { useMixStore } from "@/store/mixStore";
import { usePlayerStore } from "@/store/playerStore";

const NAMES: Record<Side, string> = { left: "Left", right: "Right" };
const SHOWN = 40;

/** Opens the decks for as long as the page is shown, or longer while both records play. */
function useDecks(): { decks: TwoDecks | null; view: View | null } {
  const local = usePlayerStore((s) => s.localActive);
  const [view, setView] = useState<View | null>(null);
  const [decks, setDecks] = useState<TwoDecks | null>(null);
  useEffect(() => {
    const mine = local ? usePlayerStore.getState().decks() : null;
    setDecks(mine);
    if (!mine) return;
    mine.onChange = setView;
    mine.onAway = (away) => useMixStore.setState({ away });
    mine.open();
    return () => {
      mine.onChange = () => {};
      mine.leave();
      setView(null);
    };
  }, [local]);
  return { decks, view };
}

export function DecksView() {
  const root = useRef<HTMLDivElement>(null);
  const works = useSoundControls();
  const { decks, view } = useDecks();
  const [choosing, setChoosing] = useState(false);
  const bunnies = useDeckBunnies(view);
  useLayoutEffect(() => followColors(root.current!), []);

  return (
    <div ref={root} className="studio p-4 sm:p-6">
      <header className="mb-4 flex items-center gap-3">
        <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label="Back to the Studio" onClick={() => useAppStore.getState().navigate({ type: "studio" })}><ArrowLeft /></Button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Two decks</h1>
          <p className="text-sm text-muted-foreground">Mix what's playing with the next song. Slide over, and it takes the lead.</p>
        </div>
      </header>
      {works && decks && view ? (
        <div className="decks">
          <Record side="left" deck={view.left} decks={decks} bunny={bunnies?.left} onChoose={() => setChoosing(true)} />
          <Mixer view={view} decks={decks} />
          <Record side="right" deck={view.right} decks={decks} bunny={bunnies?.right} onChoose={() => setChoosing(true)} />
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed p-12 text-center">
          <Disc3 aria-hidden className="h-9 w-9 text-muted-foreground" />
          <p className="max-w-sm text-sm text-muted-foreground">Play a song from your library first. Two decks work with music that Glint plays itself.</p>
          <Button size="sm" onClick={() => useAppStore.getState().navigate({ type: "library" })}>Open your library</Button>
        </div>
      )}
      {choosing && <SongPicker onClose={() => setChoosing(false)} />}
    </div>
  );
}

function useCover(track: LocalTrack | null): string | null {
  const [cover, setCover] = useState<{ path: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!track) return;
    let here = true;
    void loadLocalCover(track).then((url) => here && setCover({ path: track.path, url }));
    return () => {
      here = false;
    };
  }, [track]);
  return cover && cover.path === track?.path ? cover.url : null;
}

interface RecordProps {
  side: Side;
  deck: DeckView;
  decks: TwoDecks;
  /** How the bunny on it feels, while there is one. */
  bunny?: BunnyMood;
  onChoose: () => void;
}

function Record({ side, deck, decks, bunny, onChoose }: RecordProps) {
  const { track, positionMs, durationMs, playing } = deck;
  const cover = useCover(track);
  const surprises = useAppStore((s) => s.surprises);
  const [preview, setPreview] = useState<number | null>(null);
  const [held, setHeld] = useState(false);
  const shownMs = preview ?? positionMs;
  const name = NAMES[side];

  const scratch = (speed: number | null) => {
    decks.scratch(side, speed);
    setHeld(speed !== null);
    scratchSound(speed, isDemoSilent() || !playing ? 0 : usePlayerStore.getState().volumePercent / 100);
  };
  return (
    <section aria-label={`${name} record`} className="studio-tool deck" data-side={side}>
      <div className="flex min-h-5 items-center justify-between gap-2">
        <span className="studio-engraved">{deck.main ? "Playing now" : "Up next"}</span>
        <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
          {deck.bpm && `${Math.round(deck.bpm * deck.rate * 10) / 10} BPM`}{track?.key && <span className="deck-key">{deck.bpm ? " · " : ""}{track.key}</span>}
        </span>
      </div>
      {track ? (
        <>
          <div className="deck-record">
            <VinylRecord
              coverUrl={cover}
              isPlaying={playing}
              showNeedle
              progressRatio={durationMs > 0 ? Math.min(1, positionMs / durationMs) : 0}
              durationMs={durationMs}
              runsOut={surprises}
              onScratch={scratch}
              onDisc={bunny && <DeckBunny side={side} mood={bunny} held={held} />}
              onScrubPreview={(part) => setPreview(part * durationMs)}
              onScrubCommit={(part) => {
                setPreview(null);
                decks.seek(side, Math.min(part * durationMs, durationMs - 500));
              }}
              discClassName="h-full w-full"
              className="h-full w-full"
            />
          </div>
          <div className="min-w-0 text-center">
            <p className="truncate font-semibold">{track.title}</p>
            <p className="truncate text-sm text-muted-foreground">{track.artist}</p>
          </div>
          <Picture name={name} deck={deck} shownMs={shownMs} onSeek={(ms) => decks.seek(side, ms)} />
          {deck.failed && <p role="alert" className="text-center text-xs text-destructive">Glint can't play this song. Choose another one.</p>}
        </>
      ) : (
        <div className="deck-empty">
          <Disc3 aria-hidden className="h-8 w-8 opacity-50" />
          <p className="text-sm text-muted-foreground">Nothing comes next.</p>
        </div>
      )}
      <div className="flex justify-center gap-2">
        <button type="button" className="studio-key deck-play" disabled={!track || deck.failed} aria-label={playing ? `Pause the ${side} record` : `Play the ${side} record`} aria-pressed={playing} onClick={() => decks.toggle(side)}>
          {playing ? <Pause aria-hidden /> : <Play aria-hidden />}{playing ? "Pause" : "Play"}
        </button>
        {!deck.main && !playing && <button type="button" className="studio-key" onClick={onChoose}><ListMusic aria-hidden /> Choose a song</button>}
      </div>
    </section>
  );
}

/** How loud the song is from start to end. Click it to go there. */
function Picture({ name, deck: { bars, positionMs, durationMs }, shownMs, onSeek }: { name: string; deck: DeckView; shownMs: number; onSeek: (ms: number) => void }) {
  const part = durationMs > 0 ? Math.min(1, shownMs / durationMs) : 0;
  const shape = useMemo(() => {
    // A plain groove for songs that are still being read, or can't be
    if (!bars?.length) return "M0 15.5h100v1h-100z";
    const each = 100 / bars.length;
    return bars.map((bar, i) => {
      const high = Math.max(1, bar * 15);
      return `M${(i * each).toFixed(2)} ${(16 - high).toFixed(2)}h${(each * 0.66).toFixed(2)}v${(high * 2).toFixed(2)}h-${(each * 0.66).toFixed(2)}z`;
    }).join("");
  }, [bars]);
  const seek = (e: PointerEvent<HTMLDivElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    onSeek(Math.max(0, Math.min(1, (e.clientX - left) / width)) * Math.max(0, durationMs - 500));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const steps = sliderSteps(e);
    if (steps === null) return;
    e.stopPropagation();
    onSeek(Number.isFinite(steps) ? Math.max(0, Math.min(durationMs - 500, positionMs + steps * 5000)) : steps > 0 ? durationMs - 500 : 0);
  };
  return (
    <div>
      <div
        role="slider"
        tabIndex={0}
        aria-label={`Position of the ${name.toLowerCase()} record`}
        aria-valuemin={0}
        aria-valuemax={Math.round(durationMs / 1000)}
        aria-valuenow={Math.round(shownMs / 1000)}
        aria-valuetext={formatDuration(shownMs)}
        className="deck-picture"
        style={{ "--part": part } as CSSProperties}
        onPointerDown={(e) => e.button === 0 && seek(e)}
        onKeyDown={onKeyDown}
      >
        <svg aria-hidden viewBox="0 0 100 32" preserveAspectRatio="none"><path d={shape} /></svg>
        <svg aria-hidden viewBox="0 0 100 32" preserveAspectRatio="none" className="deck-picture-heard"><path d={shape} /></svg>
        <i aria-hidden />
      </div>
      <div className="mt-1 flex justify-between text-xs tabular-nums text-muted-foreground"><span>{formatDuration(shownMs)}</span><span>−{formatDuration(Math.max(0, durationMs - shownMs))}</span></div>
    </div>
  );
}

const SYNC_TEXT: Record<View["sync"], string> = {
  ready: "Same speed, and the beats fall together",
  listening: "Looking for the beats…",
  unknown: "Glint can't find a beat in both songs",
  "too-far": "These songs are too different in speed",
};
const toneText = (decibels: number) => (decibels <= TONE_RANGE.min ? "Off" : decibels === 0 ? "0 dB" : `${decibels > 0 ? "+" : "−"}${Math.abs(decibels)} dB`);

function Mixer({ view, decks }: { view: View; decks: TwoDecks }) {
  const knobs = (tone: "treble" | "bass", label: string) =>
    (["left", "right"] as const).map((side) => (
      <Knob key={side + tone} label={label} name={`${label}, ${side} record`} value={view[side].tone[tone]} shown={toneText(view[side].tone[tone])} min={TONE_RANGE.min} max={TONE_RANGE.max} step={1} usual={0} onChange={(value) => decks.setTone(side, tone, value)} />
    ));
  const both = Boolean(view.left.track && view.right.track);
  // Towards the record that isn't heard as much
  const to: Side = view.fader < 0.5 ? "right" : "left";
  return (
    <section aria-label="Mixer" className="studio-tool deck-mixer">
      <div className="deck-knobs">{knobs("treble", "Treble")}{knobs("bass", "Bass")}</div>
      <div className="flex flex-col items-center gap-1.5">
        <button type="button" className="studio-key" disabled={view.sync !== "ready"} aria-pressed={view.synced} onClick={() => decks.setSynced(!view.synced)}><Link2 aria-hidden /> Match the beat</button>
        <p role="status" className="min-h-8 text-balance text-center text-xs text-muted-foreground">{both ? SYNC_TEXT[view.sync] : ""}</p>
      </div>
      <Fader value={view.fader} mixing={view.left.playing && view.right.playing} onChange={(value) => decks.setFader(value)} />
      <button type="button" className="studio-key self-center" disabled={!view[to].track || view.gliding} onClick={() => decks.slide(to)}>
        {to === "left" && <ArrowLeftToLine aria-hidden />}Slide over{to === "right" && <ArrowRightToLine aria-hidden />}
      </button>
    </section>
  );
}

function Fader({ value, mixing, onChange }: { value: number; mixing: boolean; onChange: (value: number) => void }) {
  const lane = useRef<HTMLDivElement>(null);
  const follow = (e: PointerEvent) => {
    const { left, width } = lane.current!.getBoundingClientRect();
    onChange((e.clientX - left) / width);
  };
  const says = value <= 0 ? "Only the left record" : value >= 1 ? "Only the right record" : `${Math.round((1 - value) * 100)}% left, ${Math.round(value * 100)}% right`;
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Slider between the records"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      aria-valuetext={says}
      className="deck-fader"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        follow(e);
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && follow(e)}
      onDoubleClick={() => onChange(0.5)}
      onKeyDown={(e) => {
        const steps = sliderSteps(e);
        if (steps === null) return;
        e.stopPropagation();
        onChange(Number.isFinite(steps) ? Math.max(0, Math.min(1, value + steps * 0.05)) : steps > 0 ? 1 : 0);
      }}
    >
      <div ref={lane} className="deck-fader-lane"><LunaAtFader value={value} mixing={mixing} /><span className="deck-fader-cap" style={{ left: `${value * 100}%` }} /></div>
    </div>
  );
}

/** Puts a song next in the queue, which is the one on the other side. */
function SongPicker({ onClose }: { onClose: () => void }) {
  const tracks = useLibraryStore((s) => s.tracks);
  const [typed, setTyped] = useState("");
  const query = useDeferredValue(typed);
  const index = useMemo(() => buildSearchIndex(tracks), [tracks]);
  const found = useMemo(
    () => query.trim()
      ? searchLibrary(index, query, { songs: SHOWN, groups: 0 }).songs
      : tracks.filter((t) => !t.missing).sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0)).slice(0, SHOWN),
    [index, query, tracks]
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[min(40rem,calc(100dvh-2rem))] flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>Choose the other record</DialogTitle>
          <DialogDescription>It becomes the next song in your queue.</DialogDescription>
        </DialogHeader>
        <Input autoFocus value={typed} maxLength={200} placeholder="Search your library" aria-label="Search your library" className="shrink-0" onChange={(e) => setTyped(e.target.value)} />
        <ul className="-mx-2 min-h-0 flex-1 overflow-y-auto" aria-label={query.trim() ? "Found songs" : "Newest songs"}>
          {found.map((track) => (
            <li key={track.path}>
              <button
                type="button"
                className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-accent/50 focus-visible:bg-accent/50"
                onClick={() => {
                  void usePlayerStore.getState().queueLocalTracks([track], "next");
                  onClose();
                }}
              >
                <LocalCover track={track} className="h-10 w-10 rounded-md" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{track.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{track.artist}</span>
                </span>
                <span className="text-xs tabular-nums text-muted-foreground">{track.bpm ? `${Math.round(track.bpm)} BPM · ` : ""}{formatDuration(track.durationMs)}</span>
              </button>
            </li>
          ))}
          {found.length === 0 && <li className="px-2 py-6 text-center text-sm text-muted-foreground">No songs found</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
