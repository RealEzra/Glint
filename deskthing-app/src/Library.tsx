import { memo, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Disc3, ListMusic, ListOrdered, MicVocal, Music, Play, RotateCw, Shuffle, X } from "lucide-react";
import { type PagesState, RemotePages } from "../../src/lib/companion/pages";
import { isGroup, type RemoteGroup, type RemoteList, type RemoteSong } from "../../src/lib/companion/protocol";
import { takeDial, type DialMove } from "./dial";
import { library, wantCover } from "./askGlint";

/** What's open: the start, a list, or an album, artist or playlist in it. Back goes one step out. */
interface View {
  list: RemoteList | "queue" | null;
  group: RemoteGroup | null;
  title: string;
}

interface Entry {
  key: string;
  title: string;
  detail?: string;
  /** Shows this instead of a cover. */
  icon?: ReactNode;
  cover?: string | null;
  opens?: boolean;
  pick: () => void;
}

const START: View = { list: null, group: null, title: "Library" };
const LISTS: { list: RemoteList | "queue"; title: string; icon: ReactNode }[] = [
  { list: "queue", title: "Up next", icon: <ListOrdered size={26} /> },
  { list: "playlists", title: "Playlists", icon: <ListMusic size={26} /> },
  { list: "albums", title: "Albums", icon: <Disc3 size={26} /> },
  { list: "artists", title: "Artists", icon: <MicVocal size={26} /> },
  { list: "songs", title: "Songs", icon: <Music size={26} /> },
];
/** The song comes back by itself when nobody goes on choosing. */
const CLOSES_AFTER = 60_000;

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

const Row = memo(function Row({ entry, index, current, onSeen }: { entry: Entry; index: number; current: boolean; onSeen: (index: number) => void }) {
  const row = useRef<HTMLButtonElement>(null);
  const [picture, setPicture] = useState<string | null>(null);
  const { cover } = entry;
  useEffect(() => {
    let release: (() => void) | undefined;
    const watcher = new IntersectionObserver(([seen]) => {
      release?.();
      release = undefined;
      if (!seen.isIntersecting) return;
      onSeen(index);
      if (cover) release = wantCover(cover, setPicture);
    });
    watcher.observe(row.current!);
    return () => {
      watcher.disconnect();
      release?.();
    };
  }, [cover, index, onSeen]);
  return (
    <button ref={row} type="button" className="dt-row" data-row data-current={current ? "true" : "false"} onClick={entry.pick}>
      <span className="dt-row-cover">{entry.icon ?? (picture ? <img src={picture} alt="" onError={() => setPicture(null)} /> : <span aria-hidden>♪</span>)}</span>
      <span className="dt-row-text">
        <span className="dt-row-title">{entry.title}</span>
        {entry.detail && <span className="dt-row-detail">{entry.detail}</span>}
      </span>
      {entry.opens && <ChevronRight size={22} />}
    </button>
  );
});

/** One step of the way in. It stays while something in it is open, so Back finds the same place. */
function Level({ view, shown, song, moves, onOpen, onDone, onError }: {
  view: View;
  shown: boolean;
  /** The song that plays, as what's up next changes with it. */
  song: string;
  /** The shown one hears the dial. */
  moves: { current: ((move: DialMove) => void) | null };
  onOpen: (view: View) => void;
  onDone: () => void;
  onError: (message: string) => void;
}) {
  const { list, group } = view;
  const box = useRef<HTMLDivElement>(null);
  const pages = useRef<RemotePages<RemoteSong | RemoteGroup> | null>(null);
  const [state, setState] = useState<PagesState<RemoteSong | RemoteGroup> | null>(null);
  const [known, setKnown] = useState(true);
  const [at, setAt] = useState(0);
  const busy = useRef(false);

  const queueSong = list === "queue" ? song : "";
  useEffect(() => {
    if (!list) return;
    const ask = async (offset: number, limit: number) => {
      if (list !== "queue") return library.browse(list, group?.id ?? null, offset, limit);
      const queue = await library.queue(offset, limit);
      setKnown(queue.known);
      return queue;
    };
    const made = new RemotePages<RemoteSong | RemoteGroup>(ask, setState);
    pages.current = made;
    made.start();
    return () => made.stop();
  }, [list, group, queueSong]);

  const near = useCallback((index: number) => pages.current?.near(index), []);
  const run = (work: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    onError("");
    work().then(onDone, (e) => onError(messageOf(e))).then(() => (busy.current = false));
  };

  const items = state?.items ?? [];
  // Rows only draw again when their entry changes, as a Car Thing takes its time
  const made = useRef<{ items: unknown[]; entries: Entry[] }>({ items: [], entries: [] });
  if (!list && made.current.entries.length === 0) {
    made.current.entries = LISTS.map(({ list, title, icon }) => ({ key: list, title, icon, opens: true, pick: () => onOpen({ list, title, group: null }) }));
  } else if (list && made.current.items !== items && items.length > 0) {
    const old = made.current;
    const goesOn = old.items.length > 0 && items.length >= old.items.length && old.items.every((item, i) => item === items[i]);
    const toEntry = (item: RemoteSong | RemoteGroup, i: number): Entry => ({
      key: `${item.id}-${i}`,
      title: isGroup(item) ? item.name : item.title,
      detail: isGroup(item) ? item.detail : item.artist,
      cover: item.cover,
      opens: isGroup(item),
      pick: () => {
        if (isGroup(item)) return onOpen({ list, group: item, title: item.name });
        run(() => (list === "queue" ? library.jump(item.id, i) : library.play(list, group?.id ?? null, item.id, false)));
      },
    });
    const entries = goesOn ? old.entries.slice() : [];
    if (!goesOn && list !== "queue" && !isGroup(items[0])) {
      entries.push(
        { key: "play", title: "Play all", icon: <Play size={24} />, pick: () => run(() => library.play(list, group?.id ?? null, null, false)) },
        { key: "shuffle", title: "Shuffle", icon: <Shuffle size={24} />, pick: () => run(() => library.play(list, group?.id ?? null, null, true)) }
      );
    }
    for (let i = goesOn ? old.items.length : 0; i < items.length; i++) entries.push(toEntry(items[i], i));
    made.current = { items, entries };
  }
  const entries = list && items.length === 0 ? [] : made.current.entries;
  const current = Math.min(at, Math.max(0, entries.length - 1));

  const move = (step: DialMove) => {
    // Further down a list, going on asks again by itself
    if (state?.error && entries.length === 0) {
      if (step === "press") pages.current?.start();
      return;
    }
    if (step === "press") return entries[current]?.pick();
    const rows = box.current!.querySelectorAll<HTMLElement>("[data-row]");
    const view = box.current!.getBoundingClientRect();
    const inView = (row?: HTMLElement) => {
      const place = row?.getBoundingClientRect();
      return Boolean(place && place.bottom > view.top + 8 && place.top < view.bottom - 8);
    };
    let next = current + (step === "next" ? 1 : -1);
    // After scrolling with a finger, the dial goes on from what's in view
    if (!inView(rows[current])) next = Array.from(rows).findIndex(inView);
    if (next < 0 || next >= entries.length) return;
    setAt(next);
    rows[next].scrollIntoView({ block: "nearest" });
    near(next);
  };
  useEffect(() => {
    if (shown) moves.current = move;
  });

  let note = "";
  if (list && !state?.ready) note = state?.error ? "" : "Loading…";
  else if (list && entries.length === 0) {
    if (state?.loading) note = "Loading the library on your computer…";
    else if (list === "queue") note = known ? "Nothing up next." : "Glint only knows what's next for music from your library, or from Spotify with Soloist.";
    else note = group || list === "playlists" ? "No songs here yet." : "Add your music folders in Glint on your computer to see them here.";
  }
  return (
    <div ref={box} className="dt-library-list" style={shown ? undefined : { display: "none" }}>
      {entries.map((entry, i) => <Row key={entry.key} entry={entry} index={i} current={i === current} onSeen={near} />)}
      {note && <p className="dt-library-note">{note}</p>}
      {state?.error && (
        <div className="dt-library-note">
          <p role="alert">{state.error}</p>
          <button type="button" className="dt-chip active" onClick={() => pages.current?.start()}><RotateCw size={15} /> Try again</button>
        </div>
      )}
    </div>
  );
}

/** Chooses music on the Car Thing. The dial goes through the rows, its press picks one, and Back goes one step out. */
export function Library({ song, onClose }: { song: string; onClose: () => void }) {
  const [views, setViews] = useState<View[]>([START]);
  const [error, setError] = useState("");
  const moves = useRef<((move: DialMove) => void) | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const back = () => {
    setError("");
    if (views.length > 1) setViews(views.slice(0, -1));
    else onClose();
  };
  const goBack = useRef(back);
  useEffect(() => {
    goBack.current = back;
  });
  const open = useCallback((view: View) => {
    setError("");
    setViews((now) => [...now, view]);
  }, []);

  useEffect(() => {
    let timer = 0;
    const wait = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(onClose, CLOSES_AFTER);
    };
    wait();
    const release = takeDial((move) => {
      wait();
      if (move === "back") goBack.current();
      else moves.current?.(move);
    });
    const box = root.current!;
    const events = ["pointerdown", "touchstart", "touchmove"];
    for (const name of events) box.addEventListener(name, wait, { passive: true });
    return () => {
      window.clearTimeout(timer);
      release();
      for (const name of events) box.removeEventListener(name, wait);
    };
  }, [onClose]);

  return (
    <div ref={root} className="dt-library" role="dialog" aria-label="Library">
      <div className="dt-library-head">
        <button type="button" className="dt-btn dt-library-btn" aria-label={views.length > 1 ? "Back" : "Close"} onClick={back}>
          {views.length > 1 ? <ArrowLeft size={22} /> : <X size={22} />}
        </button>
        <span className="dt-library-title">{views[views.length - 1].title}</span>
        {views.length > 1 && (
          <button type="button" className="dt-btn dt-library-btn" aria-label="Close" onClick={onClose}><X size={22} /></button>
        )}
      </div>
      {error && <p role="alert" className="dt-library-error">{error}</p>}
      {views.map((view, i) => (
        <Level key={i} view={view} shown={i === views.length - 1} song={song} moves={moves} onOpen={open} onDone={onClose} onError={setError} />
      ))}
    </div>
  );
}
