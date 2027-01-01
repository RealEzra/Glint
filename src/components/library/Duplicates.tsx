import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Copy, Eye, EyeOff, Heart, Loader2, Play, Star } from "lucide-react";
import { LibraryTabs } from "@/components/library/LibraryTabs";
import { LocalCover } from "@/components/library/LocalCover";
import { useFavorites } from "@/components/library/useLibrary";
import { useRatings } from "@/components/library/useRatings";
import { Button } from "@/components/ui/button";
import { findCopies, type SongCopies, splitPath } from "@/lib/local/duplicates";
import { everyTrack } from "@/lib/local/hiddenCopies";
import type { TrackRef } from "@/lib/local/playlists";
import { starsText } from "@/lib/local/ratings";
import { readTrackDetails } from "@/lib/local/songFile";
import { audioTier } from "@/lib/local/trackDetails";
import type { LocalTrack } from "@/lib/local/types";
import { formatDuration } from "@/lib/utils";
import { useLibraryStore } from "@/store/libraryStore";
import { usePlayerStore } from "@/store/playerStore";

/** Rows that only fly past while scrolling shouldn't read files. */
const READ_AFTER_MS = 150;

const megabytes = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`;

/** What only the file itself says. Read for the copies on screen, never for the whole library. */
function useAudioFacts(track: LocalTrack | null) {
  return useQuery({
    queryKey: ["copy-details", track?.path, track?.size],
    queryFn: async ({ signal }) => {
      await new Promise((then) => window.setTimeout(then, READ_AFTER_MS));
      signal.throwIfAborted();
      return readTrackDetails(track!.path);
    },
    enabled: track !== null && !track.missing,
    staleTime: Infinity,
    retry: false,
  });
}

function CopyRow({ copy, track, hidden, keep, note }: {
  copy: TrackRef;
  /** The library song. Null when its file isn't in the library right now. */
  track: LocalTrack | null;
  hidden: boolean;
  /** The last copy that's left. Hiding it too would lose the song. */
  keep?: boolean;
  note?: string;
}) {
  const favorite = useFavorites().has(copy.path);
  const stars = useRatings().get(copy.path)?.stars ?? 0;
  const { hideCopies, showCopies } = useLibraryStore.getState();
  const playLocalTracks = usePlayerStore((s) => s.playLocalTracks);
  const facts = useAudioFacts(track);
  const [folder, file] = splitPath(copy.path);
  const { data } = facts;
  const size = data?.size || track?.size;
  const about = [
    data ? [data.format, audioTier(data)].filter(Boolean).join(", ") : file.includes(".") && file.replace(/^.*\./, "").toUpperCase(),
    data?.bitrate && `${data.bitrate.toLocaleString()} kbps`,
    size && megabytes(size),
    copy.durationMs > 0 && formatDuration(copy.durationMs),
  ].filter(Boolean);
  const problem = note ?? (!track ? "Not in your library right now" : track.missing ? "Its folder can't be reached right now" : null);

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 sm:flex-nowrap">
      <LocalCover track={track ?? undefined} className={`list-cover h-11 w-11 self-start ${hidden ? "opacity-50" : ""}`} />
      <div className={`min-w-0 flex-1 basis-[calc(100%-3.5rem)] space-y-0.5 sm:basis-0 ${hidden ? "opacity-70" : ""}`}>
        <p className="break-words text-sm font-medium"><bdi>{copy.title}</bdi></p>
        <p className="break-words text-xs text-muted-foreground">{[copy.artist, copy.album].filter(Boolean).join(" · ")}</p>
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs tabular-nums">
          <span>{about.join(" · ")}</span>
          {favorite && <Heart role="img" aria-label="Favorite" className="h-3 w-3 fill-current text-primary" />}
          {stars > 0 && <span role="img" aria-label={starsText(stars)} className="inline-flex items-center gap-0.5 text-primary">{stars}<Star className="h-3 w-3 fill-current" /></span>}
        </p>
        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {/* Long paths break after a folder rather than in the middle of a word */}
          {folder.split(/(?<=[\\/])/).map((part, i) => <Fragment key={i}>{part}<wbr /></Fragment>)}
          <span className="text-foreground/80">{file}</span>
        </p>
        {problem && <p className="text-xs font-medium">{problem}</p>}
      </div>
      <div className="ml-14 flex shrink-0 items-center gap-1 sm:ml-0">
        {track && !track.missing && (
          <Button variant="ghost" size="icon-sm" className="h-8 w-8 rounded-full" aria-label={`Play this copy of ${copy.title}`} title="Play this copy" onClick={() => void playLocalTracks([track])}>
            <Play className="h-4 w-4" />
          </Button>
        )}
        {hidden ? (
          <Button variant="secondary" size="sm" className="w-36 rounded-full" aria-label={`Show this copy of ${copy.title} again, ${file}`} onClick={() => showCopies([copy.path])}><Eye /> Show again</Button>
        ) : keep ? (
          <span className="w-36 text-center text-xs text-muted-foreground">Stays in your library</span>
        ) : (
          <Button variant="outline" size="sm" className="w-36 rounded-full" aria-label={`Hide this copy of ${copy.title}, ${file}`} onClick={() => track && hideCopies([track])}><EyeOff /> Hide this copy</Button>
        )}
      </div>
    </li>
  );
}

/** Cards of any height, of which only the ones on screen are drawn. Scrolls with the page. */
function Cards<T>({ items, keyOf, label, render }: { items: T[]; keyOf: (item: T) => string; label: string; render: (item: T) => React.ReactNode }) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const [margin, setMargin] = useState(0);
  useLayoutEffect(() => {
    const viewport = listRef.current?.closest<HTMLElement>("[data-radix-scroll-area-viewport]") ?? null;
    if (viewport !== scroller) setScroller(viewport);
    if (!listRef.current || !viewport) return;
    const top = Math.round(listRef.current.getBoundingClientRect().top - viewport.getBoundingClientRect().top + viewport.scrollTop);
    if (Math.abs(top - margin) > 1) setMargin(top);
  });
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroller,
    getItemKey: (i) => keyOf(items[i]),
    estimateSize: () => 220,
    overscan: 4,
    scrollMargin: margin,
  });
  return (
    <div ref={listRef} role="list" aria-label={label} className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map((item) => (
        <div
          key={item.key}
          ref={virtualizer.measureElement}
          data-index={item.index}
          role="listitem"
          aria-setsize={items.length}
          aria-posinset={item.index + 1}
          className="absolute inset-x-0 top-0 pb-3"
          style={{ transform: `translateY(${item.start - margin}px)` }}
        >
          {render(items[item.index])}
        </div>
      ))}
    </div>
  );
}

function Nothing({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed px-6 py-16 text-center">
      <Copy aria-hidden className="h-8 w-8 text-muted-foreground" />
      <div>
        <p className="font-semibold">{title}</p>
        <p className="mx-auto max-w-md pt-1 text-sm text-muted-foreground">{text}</p>
      </div>
    </div>
  );
}

const CARD = "divide-y rounded-2xl border bg-card/60";

/** Songs that are in the library more than once, and the copies someone hid. */
export function DuplicatesPage() {
  const all = useLibraryStore(everyTrack);
  const hidden = useLibraryStore((s) => s.hidden);
  const [tab, setTab] = useState<"copies" | "hidden">("copies");
  const id = useId();

  const [groups, setGroups] = useState<SongCopies[] | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    void findCopies(all, stop.signal).then((found) => found && setGroups(found));
    return () => stop.abort();
  }, [all]);

  const hiddenPaths = useMemo(() => new Set(hidden.map((r) => r.path)), [hidden]);
  // What changed while this page is open stays where it is, so a wrong click is easy to take back
  const [before] = useState(hidden);
  const touched = useMemo(() => {
    const was = new Set(before.map((r) => r.path));
    return new Set([...hiddenPaths].filter((path) => !was.has(path)));
  }, [before, hiddenPaths]);

  const left = (group: SongCopies) => group.copies.filter((t) => !hiddenPaths.has(t.path)).length;
  const extra = groups?.filter((g) => left(g) > 1) ?? [];
  const shown = groups?.filter((g) => left(g) > 1 || g.copies.some((t) => touched.has(t.path))) ?? [];

  const byPath = useMemo(() => new Map(all.map((t) => [t.path, t])), [all]);
  const hiddenList = useMemo(() => [...before, ...hidden.filter((r) => touched.has(r.path))], [before, hidden, touched]);
  /** Songs that still have a copy in the library. */
  const covered = new Set(groups?.flatMap((g) => (left(g) > 0 ? g.copies.map((t) => t.path) : [])));

  return (
    <>
      <div className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight">Duplicate songs</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Songs you seem to have more than once. A copy you hide leaves your library, search and mixes. Playlists, favorites, stars and Stats keep working with it.{" "}
          <span className="text-foreground">Glint never deletes or changes your music files.</span>
        </p>
      </div>
      <LibraryTabs
        id={id}
        label="Duplicate songs"
        className="grid-cols-2"
        value={tab}
        onChange={setTab}
        tabs={[
          { kind: "copies", label: groups ? `Duplicates (${extra.length.toLocaleString()})` : "Duplicates" },
          { kind: "hidden", label: `Hidden copies (${hidden.length.toLocaleString()})` },
        ]}
      />
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab}`}>
        {!groups ? (
          <p role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Comparing your songs...</p>
        ) : tab === "copies" ? (
          shown.length === 0 ? (
            <Nothing title="No duplicates found" text={hidden.length > 0 ? "The copies you hid are under Hidden copies." : "Every song is in your library once."} />
          ) : (
            <Cards
              items={shown}
              keyOf={(g) => g.key}
              label="Songs with more than one copy"
              render={(g) => (
                <ul className={CARD} aria-label={`Copies of ${g.copies[0].title}`}>
                  {g.copies.map((t) => (
                    <CopyRow key={t.path} copy={t} track={t} hidden={hiddenPaths.has(t.path)} keep={left(g) === 1} />
                  ))}
                </ul>
              )}
            />
          )
        ) : hiddenList.length === 0 ? (
          <Nothing title="No hidden copies" text="Copies you hide are listed here, and you can show them again at any time." />
        ) : (
          <Cards
            items={hiddenList}
            keyOf={(r) => r.path}
            label="Hidden copies"
            render={(ref) => {
              const track = byPath.get(ref.path) ?? null;
              const isHidden = hiddenPaths.has(ref.path);
              return (
                <ul className={CARD}>
                  <CopyRow
                    copy={track ?? ref}
                    track={track}
                    hidden={isHidden}
                    note={isHidden && track && !track.missing && !covered.has(ref.path) ? "Your library has no other copy of this song now" : undefined}
                  />
                </ul>
              );
            }}
          />
        )}
      </div>
    </>
  );
}
