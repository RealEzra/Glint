import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Disc3, Library, ListEnd, Play, Shuffle, Square, Volume2 } from "lucide-react";
import { tintStyle, useTint, useTrackCover } from "@/components/foryou/tint";
import { LocalCover } from "@/components/library/LocalCover";
import { useTrackFinder } from "@/components/library/useLibrary";
import { LunaPeeking, LunaSitting, LunaSleeping } from "@/components/party/Luna";
import { useMet } from "@/components/party/Met";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useToday } from "@/hooks/useToday";
import { catComes, type CatsPick, catsPick } from "@/lib/foryou/crateCat";
import { bestPart, type CrateAlbum, firstSample, knowsLongAgo, ownsAlbums, SAMPLE_MS, unplayedAlbums } from "@/lib/foryou/crates";
import { useQuietMusic } from "@/lib/foryou/quietMusic";
import { SnippetPlayer, type SnippetState } from "@/lib/foryou/snippetPlayer";
import { barsOf } from "@/lib/local/measured";
import { countPlays } from "@/lib/local/smartPlaylists";
import type { LocalTrack } from "@/lib/local/types";
import { useHoldsStill } from "@/lib/motion";
import { usePartyStore } from "@/lib/party/partyStore";
import { useSummon } from "@/lib/party/summon";
import { isDemoMode, isMainWindow } from "@/lib/runtime";
import { createWheelSteps } from "@/lib/wheelSteps";
import { useAppStore } from "@/store/appStore";
import { prepareSongs } from "@/store/djStore";
import { useExtrasStore } from "@/store/extrasStore";
import { nameSongs, useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";
import { useAskedWindow } from "@/store/windowStore";

/** Records drawn on each side of the one in front. The others are too far back to see. */
const NEAR = 4;
/** How far a finger moves for the next record. */
const SWIPE_PX = 46;
/** Luna wakes up, stretches and goes. */
const STRETCH_MS = 1500;

/** Where Luna sleeps in this crate, if she does. */
function useCrateCat(albums: CrateAlbum[], at: number) {
  const surprises = useAppStore((s) => s.surprises);
  const [cat, setCat] = useState<CatsPick | null>(null);
  const here = useRef(at);
  here.current = at;
  const come = async () => {
    const { songs } = await prepareSongs();
    const known = new Map(songs.map((s) => [s.track.path, s]));
    const on = usePlayerStore.getState().localPlaying()?.path;
    const pick = catsPick(albums, here.current, (on && known.get(on)) || null, (path) => known.get(path), Math.random());
    setCat((before) => before ?? pick);
    return pick;
  };
  useEffect(() => {
    if (useAppStore.getState().surprises && catComes(usePartyStore.getState().petted === "luna", Math.random())) void come();
    // Once for each crate
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { cat: surprises ? cat : null, come, leave: () => setCat(null) };
}

function useCrate(tracks: LocalTrack[]): CrateAlbum[] {
  const history = useExtrasStore((s) => s.listeningHistory);
  const finder = useTrackFinder();
  const today = useToday();
  return useMemo(() => {
    const counts = countPlays(history, finder);
    return unplayedAlbums(tracks, (t) => counts.get(t.path)?.plays ?? 0, today);
  }, [tracks, history, finder, today]);
}

function Crate({ albums, since, onClose }: { albums: CrateAlbum[]; since: string; onClose: () => void }) {
  const [at, setAt] = useState(0);
  const [out, setOut] = useState(false);
  const [song, setSong] = useState(0);
  const [snippet, setSnippet] = useState<SnippetState>("ready");
  const player = useRef<SnippetPlayer | null>(null);
  const quiet = useQuietMusic();
  const hears = isMainWindow() || isDemoMode();
  const { cat, come, leave } = useCrateCat(albums, at);
  /** The records, with Luna between two of them as null. */
  const cards: (CrateAlbum | null)[] = cat ? [...albums.slice(0, cat.album), null, ...albums.slice(cat.album)] : albums;
  const album = cards[at] as CrateAlbum | null;
  const [waking, setWaking] = useState(false);
  /** The record that Luna picked. */
  const [picked, setPicked] = useState<string | null>(null);
  const still = useHoldsStill();
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; moved: boolean } | null>(null);
  const [wheelStep] = useState(createWheelSteps);
  /** Goes up with each record, so a slow answer doesn't start the last one. */
  const turn = useRef(0);

  useEffect(() => {
    if (!hears) return;
    const snippets = new SnippetPlayer(setSnippet);
    player.current = snippets;
    const stop = usePlayerStore.subscribe((s, before) => s.isPlaying && !before.isPlaying && snippets.stop());
    return () => {
      stop();
      snippets.close();
      player.current = null;
    };
  }, [hears]);
  useEffect(() => box.current?.focus(), []);
  useMet("crate", album === null);
  useSummon("crate", () => void come().then((found) => found && setAt(found.album)));
  // She doesn't come out. She leaves, and the record she was lying against is the one to hear.
  useEffect(() => {
    if (!waking || !cat) return;
    const timer = window.setTimeout(() => {
      const from = albums[cat.album];
      setWaking(false);
      leave();
      setPicked(from.key);
      setOut(true);
      void hear(from, cat.song);
    }, still ? STRETCH_MS / 2 : STRETCH_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waking]);

  const hear = async (from: CrateAlbum, index: number) => {
    const mine = ++turn.current;
    setSong(index);
    if (!hears) return;
    quiet.pause();
    const track = from.tracks[index];
    const part = bestPart(await barsOf(track).catch(() => null), track.durationMs);
    if (mine !== turn.current) return;
    player.current?.open(track, part);
    player.current?.play(SAMPLE_MS / 1000);
  };
  const flip = (by: number) => {
    const next = Math.max(0, Math.min(cards.length - 1, at + by));
    if (next === at || waking) return;
    turn.current++;
    player.current?.stop();
    setOut(false);
    setAt(next);
  };
  const anywhere = () => {
    const others = cards.map((_, i) => i).filter((i) => i !== at && cards[i]);
    flip(others[Math.floor(Math.random() * others.length)] - at);
  };
  const pull = () => {
    if (!album) {
      usePartyStore.getState().setPetted("luna");
      return setWaking(true);
    }
    if (out) {
      turn.current++;
      player.current?.stop();
      return setOut(false);
    }
    setOut(true);
    void hear(album, firstSample(album));
  };
  const play = () => {
    if (!album) return;
    player.current?.stop();
    quiet.forget();
    void usePlayerStore.getState().playLocalTracks(album.tracks, { startIndex: 0, shuffle: false });
    onClose();
  };
  const queue = async () => {
    if (!album) return;
    player.current?.stop();
    if (await usePlayerStore.getState().queueLocalTracks(album.tracks, "end")) useMessageStore.getState().show(`Added ${nameSongs(album.tracks)} to the queue`);
  };
  const open = () => {
    if (!album) return;
    onClose();
    useAppStore.getState().navigate({ type: "library", page: { kind: "album", key: album.key } });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="pr-9">
        <h2 className="text-lg font-bold">Crate digging</h2>
        <p className="text-sm opacity-85">{albums.length === 1 ? "One album" : `${albums.length} albums`} you own and {since}. Flip through, and pull one out to hear it.</p>
      </div>
      <div
        ref={box}
        role="group"
        aria-roledescription="crate"
        aria-label={album ? `${album.title} by ${album.artist}, ${albums.indexOf(album) + 1} of ${albums.length}. Left and right arrows flip, Enter pulls it out.` : "Luna, a cat, sleeps between two records. Enter takes her out."}
        tabIndex={0}
        className="fy-crate"
        onKeyDown={(e) => {
          const by = { ArrowLeft: -1, ArrowRight: 1, PageUp: -10, PageDown: 10, Home: -albums.length, End: albums.length }[e.key];
          if (by !== undefined) flip(by);
          else if (e.key === "Enter" || e.key === " ") pull();
          else return;
          e.preventDefault();
        }}
        onWheel={(e) => {
          const by = wheelStep(e.deltaY + e.deltaX, e.timeStamp);
          if (by !== 0) flip(by);
        }}
        onPointerDown={(e) => {
          if (e.button === 0) drag.current = { x: e.clientX, moved: false };
        }}
        onPointerMove={(e) => {
          if (!drag.current || Math.abs(e.clientX - drag.current.x) < SWIPE_PX) return;
          flip(e.clientX < drag.current.x ? 1 : -1);
          drag.current = { x: e.clientX, moved: true };
        }}
        onPointerUp={() => {
          const pressed = drag.current;
          drag.current = null;
          if (pressed && !pressed.moved) pull();
        }}
        onPointerLeave={() => (drag.current = null)}
      >
        {cards.slice(Math.max(0, at - NEAR), at + NEAR + 1).map((a, i) => {
          const place = Math.max(0, at - NEAR) + i - at;
          if (!a) {
            return (
              <div key="luna" aria-hidden className="fy-cat" data-ears={place !== 0 || undefined} data-waking={waking || undefined} style={{ "--place": place, zIndex: 20 - Math.abs(place) } as CSSProperties}>
                {place !== 0 ? <LunaPeeking /> : waking ? <LunaSitting /> : <LunaSleeping />}
              </div>
            );
          }
          return (
            <div key={a.key} aria-hidden className="fy-sleeve" data-out={(place === 0 && out) || undefined} data-playing={(place === 0 && snippet === "playing") || undefined} style={{ "--place": place, zIndex: 20 - Math.abs(place) } as CSSProperties}>
              <span className="fy-sleeve-record" />
              <LocalCover track={a.tracks[0]} className="h-full w-full rounded-md text-4xl" />
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-3">
        <button type="button" className="fy-icon-button" aria-label="Flip back" disabled={at === 0} onClick={() => flip(-1)}><ChevronLeft /></button>
        <div role="status" className="min-w-0 flex-1 text-center">
          <p className="truncate text-lg font-bold">{album ? album.title : "Somebody sleeps here"}</p>
          <p className="truncate text-sm opacity-85">{album ? [album.artist, album.year, `${album.tracks.length} songs`].filter(Boolean).join(" · ") : "Between two records, of all places"}</p>
        </div>
        <button type="button" className="fy-icon-button" aria-label="Flip on" disabled={at === cards.length - 1} onClick={() => flip(1)}><ChevronRight /></button>
      </div>
      <div className="flex min-h-10 items-center justify-center gap-2 text-sm">
        {!album ? <span className="opacity-80">{waking ? "She has something in mind" : "Tap her to take her out"}</span> : out && hears ? (
          <>
            {snippet === "playing" ? <Volume2 aria-hidden className="h-4 w-4 shrink-0" /> : <Disc3 aria-hidden className="h-4 w-4 shrink-0" />}
            <span className="min-w-0 truncate">{snippet === "failed" ? "This song can't be opened right now" : `${picked === album.key ? "She picked this one: " : ""}${album.tracks[song].title}`}</span>
            <button type="button" className="fy-chip" onClick={() => void hear(album, (song + 1) % album.tracks.length)}>Another song</button>
          </>
        ) : <span className="opacity-80">{out && picked === album.key ? "She picked this one" : hears ? "Tap the record to hear 15 seconds of it" : "Tap the record to take it out"}</span>}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {(hears || !album) && <button type="button" className="fy-button-soft" disabled={waking} onClick={pull}>{!album ? "Take her out" : out ? <><Square /> Put it back</> : <><Volume2 /> Pull it out</>}</button>}
        {albums.length > 2 && <button type="button" className="fy-button-soft" onClick={anywhere}><Shuffle /> Anywhere</button>}
        <button type="button" className="fy-button-soft" disabled={!album} onClick={open}><Library /> Show album</button>
        <button type="button" className="fy-button-soft" disabled={!album} onClick={() => void queue()}><ListEnd /> Add to queue</button>
        <button type="button" className="fy-button" disabled={!album} onClick={play}><Play className="fill-current" /> Play the album</button>
      </div>
    </div>
  );
}

/** Albums that were added and then forgotten, to flip through like in a record store. */
export function CratesCard({ tracks }: { tracks: LocalTrack[] }) {
  const found = useCrate(tracks);
  const owns = useMemo(() => found.length > 0 || ownsAlbums(tracks), [found, tracks]);
  useAskedWindow({ crate: () => setAlbums(found) }, found.length > 0);
  // Playing one takes it out of the crate, but not while someone is still looking
  const [albums, setAlbums] = useState<CrateAlbum[] | null>(null);
  const since = useExtrasStore((s) => (knowsLongAgo(s.listeningHistory, Date.now()) ? "never played" : "haven't played in Glint yet"));
  const tint = useTint(useTrackCover(found[0]?.tracks[0]), "orange");
  return (
    <>
      <button type="button" disabled={found.length === 0} onClick={() => setAlbums(found)} className="fy-card fy-game-card" style={found.length > 0 ? tint : tintStyle(null, "orange")}>
        <Disc3 aria-hidden className="fy-game-icon" />
        <span className="relative min-w-0 text-left">
          <span className="block text-lg font-bold">Crate digging</span>
          <span className="block text-sm opacity-90">{found.length === 0 ? (owns ? "You've played every album you own. Impressive." : "For whole albums you never played. Your library only has single songs so far.") : `Flip through albums you own ${since === "never played" ? "but never played" : `and ${since}`}`}</span>
          {found.length > 0 && <span className="mt-3 block text-xs font-medium opacity-90">{found.length === 1 ? "1 album is waiting" : `${found.length.toLocaleString()} albums are waiting`}</span>}
        </span>
      </button>
      {albums && (
        <Dialog open onOpenChange={(open) => !open && setAlbums(null)}>
          <DialogContent className="fy-card fy-game flex max-w-2xl flex-col gap-4 overflow-hidden border-0 outline-none" style={tintStyle(null, "orange")} onKeyDown={(e) => !e.ctrlKey && !e.metaKey && e.stopPropagation()}>
            <DialogTitle className="sr-only">Crate digging</DialogTitle>
            <DialogDescription className="sr-only">Albums in your library that you {since}.</DialogDescription>
            <Crate albums={albums} since={since} onClose={() => setAlbums(null)} />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
