import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ChevronRight, ListMusic, ListPlus, ListStart, Play, Search, Shuffle, X, WifiOff } from "lucide-react";
import { useReconnecting } from "@/components/shared/ReconnectingNotice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { remote } from "@/lib/companion/client";
import { isGroup, PAGE_SIZE, type RemoteGroup, type RemoteList, type RemotePage, type RemoteSong } from "@/lib/companion/protocol";
import { devEnabled } from "@/lib/dev/devState";
import { isDemoMode, isTauriRuntime } from "@/lib/runtime";
import { cn, formatDuration } from "@/lib/utils";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

type Tab = "queue" | RemoteList;

const TABS: { id: Tab; label: string }[] = [
  { id: "queue", label: "Up next" },
  { id: "songs", label: "Songs" },
  { id: "albums", label: "Albums" },
  { id: "artists", label: "Artists" },
  { id: "playlists", label: "Playlists" },
];
const QUEUE_ROWS = 100;
const QUEUE_REFRESH_MS = 3000;
const SEARCH_WAIT_MS = 300;

/** Only pages opened from the computer's address have a library to ask for. */
export const isWebPlayer = () => !isTauriRuntime();

/** The device drawn around the player in the web demo, which this has to stay inside. */
export const demoScreen = () => (isDemoMode() || devEnabled() ? document.querySelector("[data-demo-screen]") : null);

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Row({ item, onClick, onEnqueue }: {
  item: RemoteSong | RemoteGroup;
  onClick: () => void;
  onEnqueue?: (id: string, next: boolean, title: string) => void;
}) {
  const [noCover, setNoCover] = useState(false);
  const group = isGroup(item);
  return (
    <li className="flex items-center gap-1 rounded-xl hover:bg-foreground/10 active:bg-foreground/15">
      <button
        type="button"
        onClick={onClick}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl px-2 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted/60 text-muted-foreground">
          {item.cover && !noCover ? (
            <img src={item.cover} alt="" loading="lazy" className="h-full w-full object-cover" onError={() => setNoCover(true)} />
          ) : (
            <span aria-hidden>♪</span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{group ? item.name : item.title}</span>
          <span className="block truncate text-xs text-muted-foreground">{group ? item.detail : item.artist}</span>
        </span>
        {group ? (
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        ) : (
          item.durationMs > 0 && <span className="hidden shrink-0 text-xs tabular-nums min-[380px]:block text-muted-foreground">{formatDuration(item.durationMs)}</span>
        )}
      </button>
      {!group && onEnqueue && (
        <div className="flex shrink-0 items-center gap-0.5 pr-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Play ${item.title} next`}
            title="Play next"
            className="h-11 w-11 rounded-full text-muted-foreground hover:text-foreground"
            onClick={(e) => {
              e.stopPropagation();
              onEnqueue(item.id, true, item.title);
            }}
          >
            <ListStart className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Add ${item.title} to queue`}
            title="Add to queue"
            className="h-11 w-11 rounded-full text-muted-foreground hover:text-foreground"
            onClick={(e) => {
              e.stopPropagation();
              onEnqueue(item.id, false, item.title);
            }}
          >
            <ListPlus className="h-4 w-4" />
          </Button>
        </div>
      )}
    </li>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="px-4 py-10 text-center text-sm text-muted-foreground">{children}</p>;
}

/** The songs up next on the computer. */
function Queue({ run, onNotice }: { run: (work: Promise<unknown>) => Promise<boolean>; onNotice: (text: string) => void }) {
  const [queue, setQueue] = useState<Awaited<ReturnType<typeof remote.queue>> | null>(null);
  const [error, setError] = useState("");
  const playing = usePlayerStore((s) => s.track?.id);

  const refresh = useCallback(
    () => remote.queue(0, QUEUE_ROWS).then((next) => { setQueue(next); setError(""); }, (e) => setError(messageOf(e))),
    []
  );
  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => !document.hidden && void refresh(), QUEUE_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [refresh, playing]);

  if (!queue) return <Note>{error || "Loading…"}</Note>;
  if (queue.items.length === 0) {
    return <Note>{queue.known ? "Nothing up next." : "Glint only knows what's next for music from your library, or from Spotify with Soloist."}</Note>;
  }
  return (
    <ul>
      {queue.items.map((song, index) => (
        <Row
          key={`${song.id}-${index}`}
          item={song}
          onClick={() =>
            void run(remote.jump(song.id, index)).then((ok) => {
              if (ok) onNotice(`Playing “${song.title}”`);
              return refresh();
            })
          }
        />
      ))}
      {queue.total > queue.items.length && <li><Note>And {(queue.total - queue.items.length).toLocaleString()} more</Note></li>}
    </ul>
  );
}

/** One list of the library, or the songs of one album, artist or playlist. Loads more while scrolling. */
function Browse({ list, group, search, onOpen, onPlay, onEnqueue }: {
  list: RemoteList;
  group: RemoteGroup | null;
  search: string;
  onOpen: (group: RemoteGroup) => void;
  onPlay: (id: string | null, shuffle: boolean, title?: string) => void;
  onEnqueue: (id: string, next: boolean, title: string) => void;
}) {
  const [page, setPage] = useState<(RemotePage<RemoteSong | RemoteGroup> & { loading: boolean }) | null>(null);
  const [error, setError] = useState("");
  const [tries, setTries] = useState(0);
  const endRef = useRef<HTMLLIElement | null>(null);
  const loaded = page?.items.length ?? 0;
  const hasMore = page !== null && loaded < page.total;

  const load = useCallback(
    (offset: number) => remote.browse({ list, group: group?.id ?? null, search, offset, limit: PAGE_SIZE }),
    [list, group, search]
  );

  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    const start = () =>
      load(0).then(
        (first) => {
          if (cancelled) return;
          setPage(first);
          setError("");
          // The computer is still opening its library
          if (first.loading) timer = window.setTimeout(start, 1500);
        },
        (e) => !cancelled && setError(messageOf(e))
      );
    void start();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [load, tries]);

  useEffect(() => {
    const end = endRef.current;
    if (!end || !hasMore || error) return;
    let cancelled = false;
    let asked = false;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting || asked) return;
        asked = true;
        load(loaded).then(
          (next) => {
            if (cancelled) return;
            // An empty page means the library got smaller meanwhile
            setPage((old) => old && { ...next, items: [...old.items, ...next.items], total: next.items.length ? next.total : old.items.length });
          },
          (e) => !cancelled && setError(messageOf(e))
        );
      },
      { rootMargin: "400px" }
    );
    seen.observe(end);
    return () => {
      cancelled = true;
      seen.disconnect();
    };
  }, [load, loaded, hasMore, error]);

  const retry = error && (
    <div role="alert" className="flex flex-col items-center gap-2 px-4 py-6 text-center text-sm">
      {error}
      <Button variant="secondary" size="sm" onClick={() => { setError(""); setTries((n) => n + 1); }}>Try again</Button>
    </div>
  );
  if (!page) return retry || <Note>Loading…</Note>;
  if (page.total === 0) {
    return <Note>{page.loading ? "Loading the library on your computer…" : search ? `Nothing found for “${search}”.` : group || list === "playlists" ? "No songs here yet." : "Add your music folders in Glint on your computer to see them here."}</Note>;
  }
  return (
    <>
      {(group || list === "songs") && (
        <div className="flex gap-2 px-2 pb-2">
          <Button size="sm" className="rounded-full" onClick={() => onPlay(null, false)}><Play /> Play</Button>
          <Button size="sm" variant="secondary" className="rounded-full" onClick={() => onPlay(null, true)}><Shuffle /> Shuffle</Button>
        </div>
      )}
      <ul>
        {page.items.map((item, i) => (
          <Row
            key={`${item.id}-${i}`}
            item={item}
            onClick={() => (isGroup(item) ? onOpen(item) : onPlay(item.id, false, item.title))}
            onEnqueue={onEnqueue}
          />
        ))}
        {hasMore && !error && <li ref={endRef}><Note>Loading…</Note></li>}
      </ul>
      {retry}
    </>
  );
}

function CompanionLibrary({ onClose, onEnqueue }: { onClose: () => void; onEnqueue?: (id: string, next: boolean) => Promise<unknown> }) {
  const [tab, setTab] = useState<Tab>("queue");
  const [group, setGroup] = useState<RemoteGroup | null>(null);
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const noticeTimerRef = useRef<number | undefined>(undefined);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => () => window.clearTimeout(noticeTimerRef.current), []);

  const flashNotice = useCallback((text: string) => {
    setNotice(text);
    window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(""), 2400);
  }, []);

  useEffect(() => {
    const openedFrom = document.activeElement as HTMLElement | null;
    rootRef.current?.focus({ preventScroll: true });
    return () => openedFrom?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(typed.trim()), SEARCH_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [typed]);

  const clearSearch = () => {
    setTyped("");
    setSearch("");
  };
  const open = (next: Tab) => {
    setTab(next);
    setGroup(null);
    setError("");
    clearSearch();
  };
  const back = () => {
    setGroup(null);
    clearSearch();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Focus is lost when a list changes, and the player behind this would get the keys
      if (!rootRef.current?.contains(e.target as Node)) e.stopPropagation();
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (group) back();
      else onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [group, onClose]);

  /** Shows what went wrong. Returns whether it worked. */
  const run = (work: Promise<unknown>) => {
    setError("");
    return work.then(() => true, (e) => {
      setError(messageOf(e));
      return false;
    });
  };
  const play = async (id: string | null, shuffle: boolean, title?: string) => {
    if (tab === "queue") return;
    if (await run(remote.play({ list: tab, group: group?.id ?? null, search, id, shuffle }))) {
      if (title) useMessageStore.getState().show(`Playing “${title}”`);
      onClose();
    }
  };
  const enqueue = async (id: string, next: boolean, title: string) => {
    const work = onEnqueue ? onEnqueue(id, next) : remote.enqueue(id, next);
    if (await run(work)) {
      flashNotice(next ? `Playing next — ${title}` : `Added to queue — ${title}`);
    }
  };
  const reconnecting = useReconnecting();
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label="Queue and library"
      // Tells the player's own keys to leave this alone
      data-state="open"
      tabIndex={-1}
      // The player behind this skips songs with the wheel, and opens its controls with a swipe
      onWheel={stop}
      onTouchStart={stop}
      onTouchEnd={stop}
      className={cn("inset-0 z-[71] flex flex-col bg-background pt-[var(--safe-top)] pr-[var(--safe-right)] pb-[var(--safe-bottom)] pl-[var(--safe-left)] text-foreground outline-none", demoScreen() ? "absolute" : "fixed")}
    >
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2">
        <div role="group" aria-label="Show" className="order-1 flex min-w-0 flex-1 gap-1 overflow-x-auto sm:flex-none">
          {TABS.map(({ id, label }) => (
            <Button key={id} variant={tab === id ? "secondary" : "ghost"} size="default" aria-pressed={tab === id} className={cn("shrink-0 rounded-full px-3", tab === id && "text-primary")} onClick={() => open(id)}>
              {label}
            </Button>
          ))}
        </div>
        <Button variant="ghost" size="icon" aria-label="Close queue and library" className="order-2 shrink-0 rounded-full sm:order-3 sm:ml-auto" onClick={onClose}><X /></Button>
        {tab !== "queue" && (
          <div className="relative order-3 w-full sm:order-2 sm:w-auto sm:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            {/* Phones zoom in on inputs with smaller text */}
            <Input
              type="search"
              aria-label={group ? `Search in ${group.name}` : `Search ${tab}`}
              placeholder="Search"
              maxLength={100}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              className="rounded-full pl-9 text-base"
            />
          </div>
        )}
      </div>
      {/* The player's own notice would cover the tabs, so it's behind this */}
      {reconnecting && (
        <p role="status" className="flex shrink-0 items-center justify-center gap-2 px-4 pt-3 text-sm font-semibold">
          <WifiOff className="h-4 w-4 text-primary" />
          Reconnecting…
        </p>
      )}
      {error && <p role="alert" className="shrink-0 px-4 pt-3 text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="shrink-0 truncate px-4 pt-3 text-sm font-medium text-primary">{notice}</p>}
      <div key={`${tab} ${group?.id ?? ""} ${search}`} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
        {group && (
          <div className="flex items-center gap-1 pb-2">
            <Button variant="ghost" size="icon" aria-label="Back" className="shrink-0 rounded-full" onClick={back}><ArrowLeft /></Button>
            <h2 className="min-w-0 truncate text-base font-semibold">{group.name}</h2>
          </div>
        )}
        {tab === "queue" ? (
          <Queue run={run} onNotice={flashNotice} />
        ) : (
          <Browse
            list={tab}
            group={group}
            search={search}
            onOpen={(next) => { setGroup(next); clearSearch(); }}
            onPlay={(id, shuffle, title) => void play(id, shuffle, title)}
            onEnqueue={(id, next, title) => void enqueue(id, next, title)}
          />
        )}
      </div>
    </div>,
    demoScreen() ?? document.body
  );
}

/** Web player: opens the computer's queue and library. */
export function CompanionLibraryButton({
  labeled,
  className,
  onOpen,
  onEnqueue,
}: {
  labeled?: boolean;
  className?: string;
  onOpen?: () => void;
  onEnqueue?: (id: string, next: boolean) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  if (!isWebPlayer()) return null;
  return (
    <>
      <Button
        variant={labeled ? "secondary" : "ghost"}
        size={labeled ? "sm" : "icon-sm"}
        aria-label="Queue and library"
        title="Queue and library"
        className={cn("shrink-0 rounded-full", labeled && "px-3 text-xs", className)}
        onClick={() => {
          onOpen?.();
          setOpen(true);
        }}
      >
        <ListMusic />
        {labeled && "Queue & library"}
      </Button>
      {open && <CompanionLibrary onClose={close} onEnqueue={onEnqueue} />}
    </>
  );
}
