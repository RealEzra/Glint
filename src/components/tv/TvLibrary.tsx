import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, Play, RotateCw, Shuffle } from "lucide-react";
import { useRemoteCover } from "@/hooks/useRemoteCover";
import { remote } from "@/lib/companion/client";
import { RemotePages } from "@/lib/companion/pages";
import { isGroup, type RemoteGroup, type RemoteList, type RemoteQueue, type RemoteSong } from "@/lib/companion/protocol";
import { formatDuration } from "@/lib/utils";
import { usePlayerStore } from "@/store/playerStore";

type Tab = RemoteList | "queue";

const TABS: { id: Tab; label: string }[] = [
  { id: "playlists", label: "Playlists" },
  { id: "albums", label: "Albums" },
  { id: "artists", label: "Artists" },
  { id: "songs", label: "Songs" },
  { id: "queue", label: "Up next" },
];
const QUEUE_ROWS = 100;
const QUEUE_REFRESH_MS = 5000;

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Does something on the computer, and says what went wrong. */
type Run = (work: Promise<unknown>) => void;

function Row({ item, onClick, onFocus }: { item: RemoteSong | RemoteGroup; onClick: (button: HTMLElement) => void; onFocus?: () => void }) {
  const [broken, setBroken] = useState(false);
  const cover = useRemoteCover(item.cover);
  const group = isGroup(item);
  return (
    <li data-tv-row>
      <button type="button" onClick={(e) => onClick(e.currentTarget)} onFocus={onFocus}>
        <span className="tv-row-cover">
          {cover && !broken ? <img src={cover} alt="" loading="lazy" onError={() => setBroken(true)} /> : <span aria-hidden>♪</span>}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate">{group ? item.name : item.title}</span>
          <span className="block truncate text-[0.8em] font-normal opacity-75">{group ? item.detail : item.artist}</span>
        </span>
        {group ? <ChevronRight className="shrink-0" /> : item.durationMs > 0 && <span className="shrink-0 text-[0.8em] font-normal tabular-nums opacity-75">{formatDuration(item.durationMs)}</span>}
      </button>
    </li>
  );
}

const Note = ({ children }: { children: string }) => <p className="px-[1em] py-[2em] opacity-75">{children}</p>;

/** One list of the library, or the songs of one album, artist or playlist. */
function Songs({ list, group, onOpen, run }: { list: RemoteList; group?: RemoteGroup; onOpen?: (group: RemoteGroup, button: HTMLElement) => void; run: Run }) {
  const pages = useRef<RemotePages<RemoteSong | RemoteGroup> | null>(null);
  const [state, setState] = useState<RemotePages<RemoteSong | RemoteGroup>["state"] | null>(null);
  const first = useRef<HTMLButtonElement>(null);
  const id = group?.id ?? null;
  useEffect(() => {
    const made = new RemotePages<RemoteSong | RemoteGroup>((offset, limit) => remote.browse({ list, group: id, offset, limit }), setState);
    pages.current = made;
    made.start();
    return () => made.stop();
  }, [list, id]);

  // The button that opened it is gone, and the remote needs a place to go on from
  const ready = Boolean(state?.ready);
  useEffect(() => {
    if (id && ready) first.current?.focus();
  }, [id, ready]);

  const play = (song: string | null, shuffle: boolean) => run(remote.play({ list, group: id, id: song, shuffle }));
  const { items = [], total = 0, loading, error } = state ?? {};
  return (
    <>
      {group && <h2 className="truncate px-[0.4em] pb-[0.5em] text-[1.25em] font-bold">{group.name}</h2>}
      {items.length > 0 && (group || list === "songs") && (
        <div data-tv-row className="tv-list-actions">
          <button ref={first} type="button" onClick={() => play(null, false)}><Play /> Play</button>
          <button type="button" onClick={() => play(null, true)}><Shuffle /> Shuffle</button>
        </div>
      )}
      <ul>
        {items.map((item, i) => (
          <Row
            key={`${item.id}-${i}`}
            item={item}
            onFocus={() => pages.current?.near(i)}
            onClick={(button) => (isGroup(item) ? onOpen?.(item, button) : play(item.id, false))}
          />
        ))}
      </ul>
      {error ? (
        <div data-tv-row className="tv-list-actions">
          <p role="alert" className="self-center">{error}</p>
          <button type="button" onClick={() => pages.current?.start()}><RotateCw /> Try again</button>
        </div>
      ) : !ready ? (
        <Note>Loading…</Note>
      ) : items.length < total ? (
        // For a mouse or a finger, which scroll without moving to a row
        <More key={items.length} onSeen={() => pages.current?.near(items.length)} />
      ) : (
        items.length === 0 && <Note>{loading ? "Loading the library on your computer…" : group || list === "playlists" ? "No songs here yet." : "Add your music folders in Glint on your computer to see them here."}</Note>
      )}
    </>
  );
}

function More({ onSeen }: { onSeen: () => void }) {
  const end = useRef<HTMLDivElement>(null);
  const seen = useRef(onSeen);
  useEffect(() => {
    const watcher = new IntersectionObserver(([entry]) => entry.isIntersecting && seen.current(), { rootMargin: "400px" });
    watcher.observe(end.current!);
    return () => watcher.disconnect();
  }, []);
  return <div ref={end}><Note>Loading…</Note></div>;
}

function Queue({ run }: { run: Run }) {
  const song = usePlayerStore((s) => s.track?.id);
  const [queue, setQueue] = useState<RemoteQueue | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    const ask = () =>
      remote.queue(0, QUEUE_ROWS).then(
        (next) => {
          if (cancelled) return;
          setQueue(next);
          setError("");
        },
        (e) => !cancelled && setError(messageOf(e))
      );
    void ask();
    const timer = window.setInterval(() => !document.hidden && void ask(), QUEUE_REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [song]);
  if (!queue) return <Note>{error || "Loading…"}</Note>;
  if (queue.items.length === 0) return <Note>{queue.known ? "Nothing up next." : "Glint only knows what's next for music from your library, or from Spotify with Soloist."}</Note>;
  return (
    <>
      <ul>
        {queue.items.map((item, i) => <Row key={`${item.id}-${i}`} item={item} onClick={() => run(remote.jump(item.id, i))} />)}
      </ul>
      {queue.total > queue.items.length && <Note>{`And ${(queue.total - queue.items.length).toLocaleString()} more`}</Note>}
    </>
  );
}

/** Picks music with a remote: lists on the left, what's in them on the right. TvScreen moves the focus. */
export function TvLibrary({ inGroup, onGroup, onDone }: {
  /** An album, artist or playlist is open. Back closes it first. */
  inGroup: boolean;
  onGroup: (open: boolean) => void;
  /** Something plays now. */
  onDone: () => void;
}) {
  const [tab, setTab] = useState<Tab>("playlists");
  const [group, setGroup] = useState<RemoteGroup | null>(null);
  const [error, setError] = useState("");
  const rail = useRef<HTMLDivElement>(null);
  const openedBy = useRef<HTMLElement | null>(null);
  const busy = useRef(false);

  useEffect(() => rail.current?.querySelector("button")?.focus(), []);
  const wasInGroup = useRef(false);
  useEffect(() => {
    // Someone who went to another list from here stays there
    if (wasInGroup.current && !inGroup && !rail.current?.contains(document.activeElement)) openedBy.current?.focus();
    wasInGroup.current = inGroup;
  }, [inGroup]);

  const choose = (next: Tab) => {
    if (next === tab) return;
    setTab(next);
    setError("");
    if (inGroup) onGroup(false);
  };
  const run = useCallback<Run>((work) => {
    if (busy.current) return void work.catch(() => {});
    busy.current = true;
    setError("");
    work.then(onDone, (e) => setError(messageOf(e))).finally(() => (busy.current = false));
  }, [onDone]);

  return (
    <div role="dialog" aria-label="Choose music" className="tv-library solid-panel" onClick={(e) => e.stopPropagation()}>
      <div ref={rail} data-tv-rail role="group" aria-label="Lists">
        {TABS.map(({ id, label }) => (
          <button key={id} type="button" aria-pressed={tab === id} onFocus={() => choose(id)} onClick={() => choose(id)}>{label}</button>
        ))}
      </div>
      <div className="tv-lists">
        {error && <p role="alert" className="px-[1em] py-[0.6em] font-semibold">{error}</p>}
        {/* It stays, so Back finds the same place in it */}
        <div key={tab} className="tv-list" hidden={inGroup}>
          {tab === "queue" ? (
            <Queue run={run} />
          ) : (
            <Songs
              list={tab}
              run={run}
              onOpen={(next, button) => {
                openedBy.current = button;
                setGroup(next);
                onGroup(true);
              }}
            />
          )}
        </div>
        {inGroup && group && tab !== "queue" && <div className="tv-list"><Songs list={tab} group={group} run={run} /></div>}
      </div>
    </div>
  );
}
