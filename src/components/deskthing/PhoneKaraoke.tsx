import { useCallback, useDeferredValue, useEffect, useRef, useState } from "react";
import { Hand, Loader2, Mic2, Minus, Play, Plus, Search, SkipForward, X } from "lucide-react";
import { PhoneDialog } from "@/components/deskthing/PhoneDialog";
import { Dot, NameForm, takeInvite } from "@/components/deskthing/PhoneQuiz";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useKeepAwake } from "@/hooks/useKeepAwake";
import { remote } from "@/lib/companion/client";
import { followKaraoke, useKaraokeStore } from "@/lib/companion/karaoke";
import { isGroup, type RemoteSong } from "@/lib/companion/protocol";
import { type EntryView, type KaraokeView, MOST_STEPS } from "@/lib/karaoke/night";
import { isTauriRuntime } from "@/lib/runtime";
import { cn } from "@/lib/utils";

const FOUND = 30;
const SEARCH_WAIT_MS = 300;
/** Taps go to the computer together. */
const CLAPS_EVERY_MS = 500;
/** As many as the server takes at once. */
const MOST_CLAPS = 20;

const keyText = (key: number) => (key === 0 ? "Original key" : `${Math.abs(key)} ${Math.abs(key) === 1 ? "half step" : "half steps"} ${key > 0 ? "higher" : "lower"}`);

/** Higher or lower for a voice. */
function KeyStepper({ value, song, onChange }: { value: number; song: string; onChange: (key: number) => void }) {
  return (
    <div role="group" aria-label={`Key of ${song}`} className="flex items-center gap-2">
      <Button variant="secondary" size="icon" className="h-11 w-11 rounded-full" aria-label="Lower" disabled={value <= -MOST_STEPS} onClick={() => onChange(value - 1)}><Minus /></Button>
      <span role="status" className="min-w-0 flex-1 text-center text-sm font-medium">{keyText(value)}</span>
      <Button variant="secondary" size="icon" className="h-11 w-11 rounded-full" aria-label="Higher" disabled={value >= MOST_STEPS} onClick={() => onChange(value + 1)}><Plus /></Button>
    </div>
  );
}

function Clap({ name }: { name: string }) {
  const { act } = useKaraokeStore.getState();
  const taps = useRef(0);
  const [pressed, setPressed] = useState(0);
  useEffect(() => {
    const send = () => {
      if (taps.current === 0) return;
      const times = Math.min(MOST_CLAPS, taps.current);
      taps.current = 0;
      void act({ type: "clap", times });
    };
    const timer = window.setInterval(send, CLAPS_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [act]);
  return (
    <div className="flex flex-col items-center gap-3 py-4">
      <button
        type="button"
        onClick={() => {
          taps.current++;
          setPressed((n) => n + 1);
        }}
        className="flex h-44 w-44 cursor-pointer touch-manipulation items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xl transition-transform duration-75 select-none focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none active:scale-90"
        aria-label={`Clap for ${name}`}
      >
        <Hand aria-hidden className={cn("h-20 w-20 transition-transform duration-75", pressed % 2 ? "rotate-12" : "-rotate-12")} />
      </button>
      <p className="text-center text-lg font-bold">Tap to clap for {name}</p>
    </div>
  );
}

/** What happens on the TV now, and what this phone can do about it. */
function Now({ view, entry }: { view: KaraokeView; entry: EntryView }) {
  const { act } = useKaraokeStore.getState();
  const busy = useKaraokeStore((s) => s.busy);
  const mine = entry.singer === view.you;
  const name = view.singers[entry.singer]?.name ?? "";
  if (view.phase === "applause" && !mine) return <Clap key={entry.id} name={name} />;
  const says = view.phase === "applause" ? "That was you!" : mine ? (view.phase === "next" ? "It's your turn" : "You're on") : view.phase === "next" ? `${name} is next` : `${name} sings`;
  return (
    <section aria-label="On the TV" className={cn("space-y-3 rounded-2xl border bg-card/60 p-4", mine && "border-primary/60")}>
      <div className="flex items-center gap-3">
        <Dot color={view.singers[entry.singer]?.color ?? 0}>{[...name][0]?.toUpperCase() ?? ""}</Dot>
        <div className="min-w-0">
          <p role="status" className="truncate font-bold">{says}</p>
          <p className="truncate text-sm text-muted-foreground">{entry.title} · {entry.artist}</p>
        </div>
      </div>
      {mine && view.phase !== "applause" && (
        <>
          <KeyStepper value={entry.key} song={entry.title} onChange={(key) => void act({ type: "key", entry: entry.id, key })} />
          {view.phase === "singing" && (
            <Button variant="secondary" className="h-11 w-full rounded-full" aria-pressed={!view.quiet} onClick={() => void act({ type: "voice", quiet: !view.quiet })}><Mic2 /> Singer on the record: {view.quiet ? "quieter" : "as it is"}</Button>
          )}
          <Button size="lg" className="h-12 w-full rounded-full text-base" disabled={busy} onClick={() => void act({ type: "next" })}>{view.phase === "next" ? <><Play className="fill-current" /> Start</> : <><SkipForward /> Done</>}</Button>
        </>
      )}
    </section>
  );
}

function Waiting({ view }: { view: KaraokeView }) {
  const { act } = useKaraokeStore.getState();
  if (view.list.length === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">{view.now ? "After that" : "On the list"}</h3>
      <ol className="space-y-2">
        {view.list.map((entry) => {
          const mine = entry.singer === view.you;
          const { name, color } = view.singers[entry.singer] ?? { name: "", color: 0 };
          return (
            <li key={entry.id} className={cn("space-y-2 rounded-2xl border bg-card/60 px-3 py-2", mine && "border-primary/60")}>
              <div className="flex items-center gap-3">
                <Dot color={color}>{[...name][0]?.toUpperCase() ?? ""}</Dot>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{entry.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{mine ? "You" : name}{!mine && entry.key !== 0 && ` · ${keyText(entry.key)}`}</span>
                </span>
                {mine && <Button variant="ghost" size="icon" className="h-11 w-11 rounded-full" aria-label={`Take ${entry.title} off the list`} onClick={() => void act({ type: "drop", entry: entry.id })}><X /></Button>}
              </div>
              {mine && <KeyStepper value={entry.key} song={entry.title} onChange={(key) => void act({ type: "key", entry: entry.id, key })} />}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Choose({ view }: { view: KaraokeView }) {
  const { act } = useKaraokeStore.getState();
  const [typed, setTyped] = useState("");
  const search = useDeferredValue(typed.trim());
  const [found, setFound] = useState<{ search: string; songs: RemoteSong[] } | null>(null);
  const [failed, setFailed] = useState("");
  /** The one that Glint looks up words for right now. */
  const [asking, setAsking] = useState<string | null>(null);
  useEffect(() => {
    if (!search) return setFound(null);
    let current = true;
    const timer = window.setTimeout(() => {
      remote.browse({ list: "songs", search, offset: 0, limit: FOUND }).then(
        ({ items }) => {
          if (!current) return;
          setFailed("");
          setFound({ search, songs: items.flatMap((item) => (isGroup(item) ? [] : item)) });
        },
        (e: Error) => current && setFailed(e.message)
      );
    }, SEARCH_WAIT_MS);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [search]);
  const choose = async (song: RemoteSong) => {
    setAsking(song.id);
    await act({ type: "sing", song: song.id, key: 0 });
    setAsking(null);
    if (!useKaraokeStore.getState().error) setTyped("");
  };
  return (
    <section className="space-y-2">
      <label htmlFor="karaoke-search" className="block text-sm font-semibold">{view.list.some((e) => e.singer === view.you) ? "Choose another song" : "Choose a song to sing"}</label>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input id="karaoke-search" type="search" value={typed} maxLength={200} autoComplete="off" enterKeyHint="search" placeholder="Title or artist" className="h-12 rounded-xl pl-10 text-base" onChange={(e) => setTyped(e.target.value)} />
      </div>
      {failed && search && <p role="alert" className="text-sm text-destructive">{failed}</p>}
      {search && found && (
        <ul aria-label="Found songs">
          {found.songs.map((song) => (
            <li key={song.id}>
              <button type="button" disabled={asking !== null} onClick={() => void choose(song)} className="flex min-h-13 w-full cursor-pointer items-center gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{song.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{song.artist}</span>
                </span>
                {asking === song.id ? <Loader2 aria-label="Looking for the words" className="h-5 w-5 animate-spin" /> : <Plus aria-hidden className="h-5 w-5 text-primary" />}
              </button>
            </li>
          ))}
          {found.songs.length === 0 && <li className="py-4 text-center text-sm text-muted-foreground">No songs found</li>}
        </ul>
      )}
    </section>
  );
}

function PhoneKaraoke({ onClose }: { onClose: () => void }) {
  const { view, known, busy, error, act } = useKaraokeStore();
  useEffect(() => followKaraoke({ playing: true }), []);
  const joined = view !== null && view.you !== null;
  useKeepAwake(joined && view.now?.singer === view.you);
  return (
    <PhoneDialog label="Karaoke night" title="Karaoke night" onClose={onClose}>
      {!view ? (
        <p role="status" className="py-10 text-center text-sm text-muted-foreground">{known ? "There's no karaoke night right now. On the TV, press OK and choose Karaoke night." : "Looking for karaoke night…"}</p>
      ) : !joined ? (
        <>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <NameForm button="Join" busy={busy} onName={(name) => void act({ type: "join", name })} />
        </>
      ) : (
        <>
          {view.now && <Now view={view} entry={view.now} />}
          {!view.now && view.list.length > 0 && <Button size="lg" className="h-12 w-full rounded-full text-base" disabled={busy} onClick={() => void act({ type: "next" })}><Play className="fill-current" /> Start when everyone's here</Button>}
          {error && <p role="alert" className="rounded-2xl border bg-card/60 p-3 text-sm text-destructive">{error}</p>}
          <Choose view={view} />
          <Waiting view={view} />
          <Button variant="ghost" className="w-full rounded-full text-muted-foreground" onClick={() => { void act({ type: "leave" }); onClose(); }}>Leave karaoke night</Button>
        </>
      )}
    </PhoneDialog>
  );
}

/** Web player: opens the list for the singers. There's nothing here while the TV shows something else. */
export function PhoneKaraokeButton({ className, onOpen }: { className?: string; onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  const on = useKaraokeStore((s) => s.view !== null);
  const mine = useKaraokeStore((s) => s.view !== null && s.view.now !== null && s.view.now.singer === s.view.you);
  useEffect(() => {
    // The TV window and Glint itself aren't phones
    if (isTauriRuntime()) return;
    if (takeInvite("karaoke")) setOpen(true);
    return followKaraoke({});
  }, []);
  // They may have put the phone away, and now it's their turn
  useEffect(() => {
    if (mine) setOpen(true);
  }, [mine]);
  const close = useCallback(() => setOpen(false), []);
  if (isTauriRuntime() || (!on && !open)) return null;
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Karaoke night"
        title="Karaoke night"
        className={cn("shrink-0 rounded-full text-primary", className)}
        onClick={() => {
          onOpen?.();
          setOpen(true);
        }}
      >
        <Mic2 />
      </Button>
      {open && <PhoneKaraoke onClose={close} />}
    </>
  );
}
