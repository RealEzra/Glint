import { useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle, ChevronRight, FileUp, FolderCog, FolderPlus, Heart, ListFilter, ListMusic, Loader2, Music, Pencil, Play, Plus,
  RefreshCw, Search, Server, Trash2, X,
} from "lucide-react";
import { AlbumCard } from "@/components/library/AlbumCard";
import { ContinueQueue } from "@/components/library/ContinueQueue";
import { CoverPage } from "@/components/library/CoverPage";
import { DuplicatesPage } from "@/components/library/Duplicates";
import { FolderPage, FolderRows, FoldersPage } from "@/components/library/Folders";
import { ImportPlaylists } from "@/components/library/ImportPlaylists";
import { LetterMenu, ListToolbar, SortMenu } from "@/components/library/ListToolbar";
import { LibraryTabs } from "@/components/library/LibraryTabs";
import { LibrarySource } from "@/components/library/LibrarySource";
import { LocalCover } from "@/components/library/LocalCover";
import { NameDialog } from "@/components/library/NameDialog";
import { count, HEADER_COVER, PageHeader, PlayButtons, totalTime } from "@/components/library/PageHeader";
import { SmartPlaylistDialog } from "@/components/library/SmartPlaylistDialog";
import { SongList, type SongEntry } from "@/components/library/SongList";
import { SongMenu } from "@/components/library/SongMenu";
import { useTrackFinder } from "@/components/library/useLibrary";
import { useRatings } from "@/components/library/useRatings";
import { useSmartSongs } from "@/components/library/useSmartSongs";
import { VirtualRows } from "@/components/library/VirtualRows";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  buildAlbums, buildArtists, buildGenres, byAlbumOrder, fileType, findLetters, megabytes, songMatcher, sortAlbums, sortSongs, textMatches,
  type AlbumSort, type LibraryAlbum, type LibraryGroup, type SongSort,
} from "@/lib/local/libraryIndex";
import { buildFolders, isFilePath, type LibraryFolder } from "@/lib/local/folders";
import { recallPage, rememberPage } from "@/hooks/usePageMemory";
import { m3uFileName, writeM3u } from "@/lib/local/m3u";
import type { TrackRef } from "@/lib/local/playlists";
import { chooseLyricsFolder, getLyricsFolder } from "@/lib/local/songFile";
import type { LocalTrack } from "@/lib/local/types";
import { getAndroidBridge, isAndroidRuntime, isDemoMode } from "@/lib/runtime";
import { saveFile } from "@/lib/saveFile";
import { isServerPath } from "@/lib/server/serverSong";
import { cn } from "@/lib/utils";
import { useAppStore, type LibraryPage } from "@/store/appStore";
import { useLibraryStore } from "@/store/libraryStore";
import { nameSongs, useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";
import { canUseServer, useServerStore } from "@/store/serverStore";
import { useAskedWindow } from "@/store/windowStore";

const TABS = [
  { kind: "songs", label: "Songs" },
  { kind: "albums", label: "Albums" },
  { kind: "artists", label: "Artists" },
  { kind: "genres", label: "Genres" },
  { kind: "folders", label: "Folders" },
  { kind: "playlists", label: "Playlists" },
] as const;

type Tab = (typeof TABS)[number]["kind"];

const SORTS: { id: SongSort; label: string }[] = [
  { id: "title", label: "Title" },
  { id: "artist", label: "Artist" },
  { id: "album", label: "Album" },
  { id: "added", label: "Recently added" },
  { id: "duration", label: "Length" },
  { id: "rating", label: "Rating" },
  { id: "type", label: "File type" },
  { id: "size", label: "File size" },
];

/** What a row says when that's what the list is sorted by. */
const NOTES: Partial<Record<SongSort, (track: LocalTrack) => string>> = { type: fileType, size: (t) => (t.size ? megabytes(t.size) : "") };

const ALBUM_SORTS: { id: AlbumSort; label: string }[] = [
  { id: "title", label: "Title" },
  { id: "artist", label: "Artist" },
  { id: "year", label: "Newest" },
  { id: "added", label: "Recently added" },
];

/** A sort order that's remembered on this device. */
function useSavedSort<T extends string>(key: string, options: { id: T }[]): [T, (sort: T) => void] {
  const [sort, setSort] = useState<T>(() => (options.find((o) => o.id === localStorage.getItem(key)) ?? options[0]).id);
  return [
    sort,
    (next) => {
      setSort(next);
      localStorage.setItem(key, next);
    },
  ];
}

type NewPlaylist = (tracks: LocalTrack[]) => void;

const NO_TRACKS: LocalTrack[] = [];

export function LibraryView({ page }: { page: LibraryPage }) {
  const navigate = useAppStore((s) => s.navigate);
  const { tracks, folders, status, progress, error, clearError, addFolders, refresh, requestAndroidAccess } = useLibraryStore();
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const localHeld = usePlayerStore((s) => s.localHeld);
  const resumeLocal = usePlayerStore((s) => s.resumeLocal);
  const hasServer = useServerStore((s) => s.server !== null);
  const isAndroid = isAndroidRuntime();
  const isDemo = isDemoMode();

  const route = useAppStore((s) => s.route);
  const [query, setQuery] = useState(() => recallPage(route)?.query ?? "");
  // Going back also brings back what was searched for. A new page keeps the current search.
  const [shownRoute, setShownRoute] = useState(route);
  if (route !== shownRoute) {
    setShownRoute(route);
    setQuery(recallPage(route)?.query ?? query);
  }
  useEffect(() => rememberPage(route, { query }), [route, query]);
  const search = useDeferredValue(query.trim());
  const [manageOpen, setManageOpen] = useState(false);
  const [naming, setNaming] = useState<LocalTrack[] | null>(null);
  const [smartOpen, setSmartOpen] = useState(false);
  useAskedWindow({ playlist: () => setNaming([]), smartPlaylist: () => setSmartOpen(true) });

  // Hiding a copy changes the library, and the page for that shows none of these
  const listed = page.kind === "duplicates" ? NO_TRACKS : tracks;
  const albums = useMemo(() => buildAlbums(listed), [listed]);
  const artists = useMemo(() => buildArtists(listed), [listed]);
  const genres = useMemo(() => buildGenres(listed), [listed]);

  // Phones name their folders in their own way, and the songs of the demo aren't really on the disk
  const hasFolders = !isAndroid && (tracks.length > 0 ? tracks.some((t) => isFilePath(t.path)) : !isDemo);
  const needsFolders = hasFolders && (page.kind === "folders" || page.kind === "folder" || search !== "");
  const folderTree = useMemo(() => buildFolders(needsFolders ? tracks : [], folders), [needsFolders, tracks, folders]);
  const allFolders = useMemo(() => [...folderTree.byKey.values()], [folderTree]);
  const tabs = hasFolders ? TABS : TABS.filter((t) => t.kind !== "folders");

  const pageId = JSON.stringify(page);
  const tabsId = useId();

  const isTab = TABS.some((t) => t.kind === page.kind);
  const busy = status === "loading" || status === "scanning";
  const newPlaylist: NewPlaylist = setNaming;

  const renderPage = () => {
    const tab = TABS.find((t) => t.kind === page.kind)?.kind;
    if (search && tab && (tracks.length > 0 || tab === "playlists")) {
      return <SearchResults search={search} tab={tab} tracks={tracks} albums={albums} artists={artists} genres={genres} folders={allFolders} onNewPlaylist={newPlaylist} />;
    }
    if (page.kind === "playlists") return <PlaylistsPage onNew={() => setNaming([])} onNewSmart={() => setSmartOpen(true)} />;
    if (page.kind === "playlist") return <PlaylistPage id={page.id} onNewPlaylist={newPlaylist} />;
    if (status === "needs-permission") return <AndroidAccess onAllow={requestAndroidAccess} />;
    if (tracks.length === 0) {
      if (busy || status === "idle") return <Empty icon={Loader2} spin title={status === "scanning" ? "Reading your music..." : "Loading your library..."} />;
      return isAndroid ? (
        <Empty icon={Music} title="No music found on this phone" text="Add songs to your phone, then tap Refresh.">
          <Button size="sm" onClick={() => void refresh()}><RefreshCw /> Refresh</Button>
        </Empty>
      ) : (
        <Empty
          icon={Music}
          title={folders.length > 0 ? "No music in your folders yet" : "Add your music"}
          text="Choose a folder and Glint remembers the songs inside. Supports MP3, M4A, FLAC, OGG, Opus, and WAV."
        >
          <Button size="sm" onClick={() => void addFolders()}><FolderPlus /> Add folder</Button>
          {canUseServer() && !hasServer && (
            <Button size="sm" variant="ghost" onClick={() => navigate({ type: "settings", tab: "server" })}><Server /> Connect a music server</Button>
          )}
        </Empty>
      );
    }
    switch (page.kind) {
      case "songs":
        return <SongsPage tracks={tracks} onNewPlaylist={newPlaylist} />;
      case "duplicates":
        return <DuplicatesPage />;
      case "albums":
        return <AlbumsPage albums={albums} />;
      case "artists":
        return <GroupsPage groups={artists} kind="artist" />;
      case "genres":
        return <GroupsPage groups={genres} kind="genre" />;
      case "folders":
        return <FoldersPage top={folderTree.top} onNewPlaylist={newPlaylist} />;
      case "folder": {
        const folder = folderTree.byKey.get(page.key);
        return folder ? <FolderPage folder={folder} onNewPlaylist={newPlaylist} /> : <Gone what="folder" />;
      }
      case "album":
        return <AlbumPage album={albums.find((a) => a.key === page.key)} onNewPlaylist={newPlaylist} />;
      case "artist":
        return <GroupPage group={artists.find((a) => a.key === page.key)} kind="artist" onNewPlaylist={newPlaylist} />;
      case "genre":
        return <GroupPage group={genres.find((g) => g.key === page.key)} kind="genre" onNewPlaylist={newPlaylist} />;
    }
  };

  return (
    <div className="library-root">
      <div className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
        {isTab && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold tracking-tight">Library</h1>
                <p className="text-sm text-muted-foreground" aria-live="polite">
                  {status === "scanning" && progress && progress.total > 0
                    ? `Checking files: ${progress.done.toLocaleString()} of ${progress.total.toLocaleString()}`
                    : `${count(tracks.length, "song")} · ${count(albums.length, "album")} · ${count(artists.length, "artist")}`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {busy && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                {!isAndroid && !isDemo && (
                  <Button size="sm" variant="secondary" className="rounded-full" disabled={busy} onClick={() => void addFolders()}>
                    <FolderPlus /> Add folder
                  </Button>
                )}
                {!isDemo && (
                  <Button size="sm" variant="ghost" className="rounded-full" onClick={() => setManageOpen(true)}>
                    <FolderCog /> Manage
                  </Button>
                )}
              </div>
            </div>

            <LibrarySource shown="computer" />

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <LibraryTabs id={tabsId} label="Library" tabs={tabs} value={page.kind} onChange={(kind) => navigate({ type: "library", page: { kind } })} className={hasFolders ? "grid-cols-6" : "grid-cols-5"} />
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Search library"
                  placeholder="Search your library"
                  className="pl-9 pr-9"
                />
                {query && (
                  <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </>
        )}

        {localHeld && (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-primary/40 bg-primary/10 px-4 py-2.5 text-sm">
            <span>Another app is playing. Your music is paused.</span>
            <Button size="sm" className="rounded-full" onClick={resumeLocal}><Play className="fill-current" /> Resume</Button>
          </div>
        )}
        {isTab && <ContinueQueue />}
        {error && (
          <div role="alert" className="flex items-center gap-2 rounded-2xl bg-destructive/15 px-4 py-2.5 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 break-words">{error}</span>
            <button type="button" aria-label="Dismiss" onClick={clearError} className="cursor-pointer"><X className="h-4 w-4" /></button>
          </div>
        )}

        <div
          key={pageId}
          className="library-page space-y-4"
          {...(isTab && { role: "tabpanel", id: `${tabsId}-panel`, "aria-labelledby": `${tabsId}-${page.kind}` })}
        >
          {renderPage()}
        </div>

        {manageOpen && <ManageDialog onClose={() => setManageOpen(false)} />}
        {smartOpen && (
          <SmartPlaylistDialog
            onClose={() => setSmartOpen(false)}
            onSubmit={(name, rules) => {
              const id = createPlaylist(name, [], rules);
              if (id) navigate({ type: "library", page: { kind: "playlist", id } });
            }}
          />
        )}
        {naming && (
          <NameDialog
            title="New playlist"
            action="Create"
            onClose={() => setNaming(null)}
            onSubmit={(name) => {
              const id = createPlaylist(name, naming);
              if (!id) return;
              if (naming.length > 0) useMessageStore.getState().show(`Added ${nameSongs(naming)} to “${name}”`);
              else navigate({ type: "library", page: { kind: "playlist", id } });
            }}
          />
        )}
      </div>
    </div>
  );
}

export function Empty({ icon: Icon, spin, title, text, children }: {
  icon: typeof Music; spin?: boolean; title: string; text?: string; children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed px-6 py-16 text-center">
      <Icon className={cn("h-8 w-8 text-muted-foreground", spin && "animate-spin")} />
      <div>
        <p className="font-semibold">{title}</p>
        {text && <p className="mx-auto max-w-md pt-1 text-sm text-muted-foreground">{text}</p>}
      </div>
      {children}
    </div>
  );
}

function AndroidAccess({ onAllow }: { onAllow: () => void }) {
  return (
    <Empty
      icon={Music}
      title="Play the music on this phone"
      text="Glint needs Android's music permission to list your songs. They stay on your phone, and Glint never changes or uploads them."
    >
      <Button size="sm" onClick={onAllow}>Allow access</Button>
    </Empty>
  );
}

const asEntries = (tracks: LocalTrack[]): SongEntry[] => tracks.map((track) => ({ track }));

function SongsPage({ tracks, onNewPlaylist }: { tracks: LocalTrack[]; onNewPlaylist: NewPlaylist }) {
  const [sort, setSort] = useSavedSort("glint_library_sort", SORTS);
  const ratings = useRatings();
  // Only sorting by them needs a new order when one changes
  const stars = sort === "rating" ? ratings : null;
  const sorted = useMemo(() => sortSongs(tracks, sort, (path) => stars?.get(path)?.stars ?? 0), [tracks, sort, stars]);
  const sized = useMemo(() => tracks.some((t) => t.size), [tracks]);
  const sorts = SORTS.filter(({ id }) => id === sort || (id === "rating" ? ratings.size > 0 : id !== "size" || sized));
  const entries = useMemo(() => asEntries(sorted), [sorted]);
  const letters = useMemo(() => (sort === "title" || sort === "artist" || sort === "album" ? findLetters(sorted.map((t) => t[sort])) : []), [sorted, sort]);
  const jump = useRef<((index: number) => void) | null>(null);

  return (
    <>
      <ListToolbar>
        <PlayButtons tracks={sorted} />
        <span className="flex-1" />
        <LetterMenu letters={letters} onJump={(index) => jump.current?.(index)} />
        <SortMenu options={sorts} value={sort} onChange={setSort} />
      </ListToolbar>
      <SongList songs={entries} onNewPlaylist={onNewPlaylist} jumpRef={jump} note={NOTES[sort]} />
    </>
  );
}

function AlbumsPage({ albums }: { albums: LibraryAlbum[] }) {
  const [sort, setSort] = useSavedSort("glint_album_sort", ALBUM_SORTS);
  const sorted = useMemo(() => sortAlbums(albums, sort), [albums, sort]);
  const letters = useMemo(() => (sort === "title" || sort === "artist" ? findLetters(sorted.map((a) => a[sort])) : []), [sorted, sort]);
  const jump = useRef<((index: number) => void) | null>(null);
  return (
    <>
      <ListToolbar>
        <span className="flex-1" />
        <LetterMenu letters={letters} onJump={(index) => jump.current?.(index)} />
        <SortMenu options={ALBUM_SORTS} value={sort} onChange={setSort} />
      </ListToolbar>
      <AlbumGrid albums={sorted} jumpRef={jump} />
    </>
  );
}

/** All artists or all genres. */
function GroupsPage({ groups, kind }: { groups: LibraryGroup[]; kind: GroupKind }) {
  const letters = useMemo(() => findLetters(groups.map((g) => g.name)), [groups]);
  const jump = useRef<((index: number) => void) | null>(null);
  return (
    <>
      {letters.length > 1 && (
        <ListToolbar>
          <span className="flex-1" />
          <LetterMenu letters={letters} onJump={(index) => jump.current?.(index)} />
        </ListToolbar>
      )}
      <GroupList groups={groups} kind={kind} jumpRef={jump} />
    </>
  );
}

/** How many of each kind to show before "Show all". */
const FEW = 6;

/** Everything that matches a search, with the open tab's results first. */
function SearchResults({ search, tab, tracks, albums, artists, genres, folders, onNewPlaylist }: {
  search: string; tab: Tab; tracks: LocalTrack[]; albums: LibraryAlbum[]; artists: LibraryGroup[]; genres: LibraryGroup[]; folders: LibraryFolder[]; onNewPlaylist: NewPlaylist;
}) {
  const navigate = useAppStore((s) => s.navigate);
  const allPlaylists = useAllPlaylists();
  const found = useMemo(
    () => ({
      songs: asEntries(sortSongs(tracks.filter(songMatcher(search)), "title")),
      albums: albums.filter((a) => textMatches(search, a.title, a.artist)),
      artists: artists.filter((a) => textMatches(search, a.name)),
      genres: genres.filter((g) => textMatches(search, g.name)),
      folders: folders.filter((f) => textMatches(search, f.name)),
      playlists: allPlaylists.filter((p) => textMatches(search, p.name)),
    }),
    [search, tracks, albums, artists, genres, folders, allPlaylists]
  );
  const kinds = TABS.filter((t) => found[t.kind].length > 0).sort((a, b) => Number(b.kind === tab) - Number(a.kind === tab));
  if (kinds.length === 0) return <p className="py-12 text-center text-sm text-muted-foreground">Nothing matches “{search}”.</p>;

  const list = (kind: Tab, all: boolean) => {
    const max = all ? undefined : FEW;
    switch (kind) {
      case "songs":
        return <SongList songs={found.songs} limit={max} onNewPlaylist={onNewPlaylist} />;
      case "albums":
        return <AlbumGrid albums={found.albums.slice(0, max)} />;
      case "artists":
        return <GroupList groups={found.artists.slice(0, max)} kind="artist" />;
      case "genres":
        return <GroupList groups={found.genres.slice(0, max)} kind="genre" />;
      case "folders":
        return <FolderRows folders={found.folders.slice(0, max)} onNewPlaylist={onNewPlaylist} showParent />;
      case "playlists":
        return <PlaylistRows playlists={found.playlists.slice(0, max)} />;
    }
  };
  return (
    <div className="space-y-6">
      {kinds.map(({ kind, label }) => (
        <section key={kind} aria-label={label} className="space-y-2">
          <div className="flex min-h-8 items-center justify-between gap-3">
            <h2 className="text-base font-bold tracking-tight">{label} <span className="font-normal text-muted-foreground">{found[kind].length.toLocaleString()}</span></h2>
            {kind !== tab && found[kind].length > FEW && (
              <Button variant="ghost" size="sm" onClick={() => navigate({ type: "library", page: { kind } })}>Show all</Button>
            )}
          </div>
          {list(kind, kind === tab)}
        </section>
      ))}
    </div>
  );
}

type JumpRef = React.RefObject<((index: number) => void) | null>;

interface AlbumGridProps {
  albums: LibraryAlbum[];
  jumpRef?: JumpRef;
  /** The three below are for albums on a server, whose songs aren't here yet. */
  onOpen?: (key: string) => void;
  onPlay?: (key: string) => Promise<void>;
  playingKey?: string;
}

export function AlbumGrid({ albums, jumpRef, onOpen, onPlay, playingKey }: AlbumGridProps) {
  const navigate = useAppStore((s) => s.navigate);
  const playLocalTracks = usePlayerStore((s) => s.playLocalTracks);
  const playingPath = usePlayerStore((s) => (s.localActive ? s.track?.queueUid : undefined));
  const localKey = useMemo(
    () => (onPlay || !playingPath ? undefined : albums.find((a) => a.tracks.some((t) => t.path === playingPath))?.key),
    [albums, onPlay, playingPath]
  );
  const current = onPlay ? playingKey : localKey;
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    // Measured before the first paint, so the page has its full height right away
    setWidth(Math.floor(ref.current.getBoundingClientRect().width));
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  const columns = Math.max(2, Math.floor(width / 170));
  const rowJump = useRef<((row: number) => void) | null>(null);
  if (jumpRef) jumpRef.current = (index) => rowJump.current?.(Math.floor(index / columns));
  const gap = 12;
  const rowHeight = Math.floor((width - gap * (columns - 1)) / columns) + 58;

  return (
    <div ref={ref}>
      {albums.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">No albums to show.</p>}
      {width > 0 && (
        <VirtualRows
          count={Math.ceil(albums.length / columns)}
          rowHeight={rowHeight}
          jumpRef={rowJump}
          renderRow={(row) => (
            <div className="grid" style={{ gap, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
              {albums.slice(row * columns, (row + 1) * columns).map((album) => (
                <AlbumCard
                  key={album.key}
                  album={album}
                  current={current === album.key}
                  onOpen={() => (onOpen ? onOpen(album.key) : navigate({ type: "library", page: { kind: "album", key: album.key } }))}
                  onPlay={onPlay ? () => onPlay(album.key) : () => playLocalTracks(album.tracks.filter((t) => !t.missing), { shuffle: false })}
                />
              ))}
            </div>
          )}
        />
      )}
    </div>
  );
}

type GroupKind = "artist" | "genre";

function GroupList({ groups, kind, jumpRef }: { groups: LibraryGroup[]; kind: GroupKind; jumpRef?: JumpRef }) {
  const navigate = useAppStore((s) => s.navigate);
  if (groups.length === 0) {
    return (
      <p className="py-12 text-center text-sm text-muted-foreground">
        {kind === "genre" ? "None of your songs have a genre in their file." : "No artists to show."}
      </p>
    );
  }
  return (
    <VirtualRows
      count={groups.length}
      rowHeight={60}
      jumpRef={jumpRef}
      renderRow={(i) => {
        const group = groups[i];
        if (!group) return null;
        return (
          <button
            type="button"
            onClick={() => navigate({ type: "library", page: { kind, key: group.key } })}
            className="flex h-[56px] w-full cursor-pointer items-center gap-3 rounded-xl px-2 text-left hover:bg-accent/60"
          >
            <LocalCover track={group.tracks[0]} className={cn("h-10 w-10", kind === "artist" ? "rounded-full" : "list-cover")} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{group.name}</span>
              <span className="block text-xs text-muted-foreground">
                {group.albumCount > 0 && `${count(group.albumCount, "album")} · `}{count(group.tracks.length, "song")}
              </span>
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </button>
        );
      }}
    />
  );
}

function Gone({ what }: { what: string }) {
  const navigate = useAppStore((s) => s.navigate);
  return (
    <Empty icon={Music} title={`This ${what} isn't in your library anymore`}>
      <Button size="sm" onClick={() => navigate({ type: "library", page: { kind: "songs" } })}>Open library</Button>
    </Empty>
  );
}

function AlbumPage({ album, onNewPlaylist }: { album: LibraryAlbum | undefined; onNewPlaylist: NewPlaylist }) {
  const entries = useMemo(() => asEntries(album?.tracks ?? []), [album]);
  if (!album) return <Gone what="album" />;
  return (
    <CoverPage track={album.tracks[0]}>
      <PageHeader
        cover={<LocalCover track={album.tracks[0]} className={HEADER_COVER} />}
        kind="Album"
        title={album.title}
        detail={[album.artist, album.year || null, count(album.tracks.length, "song"), totalTime(album.tracks)].filter(Boolean).join(" · ")}
      >
        <PlayButtons tracks={album.tracks} />
        <SongMenu tracks={album.tracks} label={album.title} onNewPlaylist={onNewPlaylist} />
      </PageHeader>
      <SongList songs={entries} numbered onNewPlaylist={onNewPlaylist} />
    </CoverPage>
  );
}

/** Big genres have hundreds of albums, which would hide the songs below them. */
const SOME_ALBUMS = 12;

/** One artist or one genre. */
function GroupPage({ group, kind, onNewPlaylist }: { group: LibraryGroup | undefined; kind: GroupKind; onNewPlaylist: NewPlaylist }) {
  const albums = useMemo(() => (group ? sortAlbums(buildAlbums(group.tracks), "year") : []), [group]);
  const entries = useMemo(() => {
    const tracks = [...albums.flatMap((a) => a.tracks), ...(group?.tracks.filter((t) => !t.album).sort(byAlbumOrder) ?? [])];
    return asEntries(tracks);
  }, [albums, group]);
  const [allAlbums, setAllAlbums] = useState(false);
  if (!group) return <Gone what={kind} />;
  return (
    <CoverPage track={group.tracks[0]}>
      <PageHeader
        cover={<LocalCover track={group.tracks[0]} className={cn(HEADER_COVER, kind === "artist" && "rounded-full")} />}
        kind={kind === "artist" ? "Artist" : "Genre"}
        title={group.name}
        detail={`${count(group.tracks.length, "song")} · ${totalTime(group.tracks)}`}
      >
        <PlayButtons tracks={entries.map((e) => e.track)} />
        <SongMenu tracks={entries.map((e) => e.track)} label={group.name} onNewPlaylist={onNewPlaylist} />
      </PageHeader>
      {albums.length > 0 && <AlbumGrid albums={allAlbums ? albums : albums.slice(0, SOME_ALBUMS)} />}
      {!allAlbums && albums.length > SOME_ALBUMS && (
        <Button variant="secondary" size="sm" className="rounded-full" onClick={() => setAllAlbums(true)}>Show all {albums.length.toLocaleString()} albums</Button>
      )}
      <h2 className="pt-2 text-base font-bold tracking-tight">Songs</h2>
      <SongList songs={entries} onNewPlaylist={onNewPlaylist} />
    </CoverPage>
  );
}

interface PlaylistRow {
  /** Null for favorites. */
  id: string | null;
  name: string;
  tracks: TrackRef[];
  smart?: boolean;
}

function useAllPlaylists(): PlaylistRow[] {
  const favorites = useLibraryStore((s) => s.favorites);
  const playlists = useLibraryStore((s) => s.playlists);
  const findSongs = useSmartSongs();
  return useMemo(
    () => [
      { id: null, name: "Favorites", tracks: favorites },
      ...playlists.map(({ id, name, tracks, rules }) => ({ id, name, tracks: rules ? findSongs(rules) : tracks, smart: Boolean(rules) })),
    ],
    [favorites, playlists, findSongs]
  );
}

function PlaylistsPage({ onNew, onNewSmart }: { onNew: () => void; onNewSmart: () => void }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" className="rounded-full" onClick={onNew}><Plus /> New playlist</Button>
        <Button size="sm" variant="secondary" className="rounded-full" onClick={onNewSmart}><ListFilter /> New smart playlist</Button>
        <ImportPlaylists />
      </div>
      <PlaylistRows playlists={useAllPlaylists()} />
    </div>
  );
}

function PlaylistRows({ playlists }: { playlists: PlaylistRow[] }) {
  const navigate = useAppStore((s) => s.navigate);
  const finder = useTrackFinder();
  return (
    <div className="space-y-1">
      {playlists.map((p) => (
        <button
          key={p.id ?? "favorites"}
          type="button"
          onClick={() => navigate({ type: "library", page: { kind: "playlist", id: p.id } })}
          className="flex h-[60px] w-full cursor-pointer items-center gap-3 rounded-xl px-2 text-left hover:bg-accent/60"
        >
          <PlaylistCover favorites={p.id === null} track={p.tracks.length > 0 ? finder.find(p.tracks[0]) : null} className="list-cover h-11 w-11" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{p.name}</span>
            <span className="block text-xs text-muted-foreground">{p.smart && "Smart playlist · "}{count(p.tracks.length, "song")}</span>
          </span>
          <ChevronRight className="h-4 w-4 text-muted-foreground" />
        </button>
      ))}
    </div>
  );
}

function PlaylistCover({ favorites, track, className }: { favorites: boolean; track: LocalTrack | null; className: string }) {
  if (track && !favorites) return <LocalCover track={track} className={className} />;
  const Icon = favorites ? Heart : ListMusic;
  return (
    <div className={cn("flex shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary", className)}>
      <Icon className={cn("h-[40%] w-[40%]", favorites && "fill-current")} />
    </div>
  );
}

async function exportPlaylist(name: string, tracks: TrackRef[]) {
  try {
    // Other players can't open songs on a music server
    const files = tracks.filter((t) => !isServerPath(t.path));
    const left = tracks.length - files.length;
    if (files.length === 0) throw new Error("All of its songs are on your music server, and other players can't open those.");
    if ((await saveFile(m3uFileName(name), writeM3u(name, files))) && left > 0) {
      useMessageStore.getState().show(`Left out ${count(left, "song")} on your music server, since other players can't open ${left === 1 ? "it" : "them"}`);
    }
  } catch (err) {
    useLibraryStore.setState({ error: `The playlist wasn't exported. ${err instanceof Error ? err.message : String(err)}` });
  }
}

function PlaylistPage({ id, onNewPlaylist }: { id: string | null; onNewPlaylist: NewPlaylist }) {
  const navigate = useAppStore((s) => s.navigate);
  const finder = useTrackFinder();
  const favorites = useLibraryStore((s) => s.favorites);
  const playlist = useLibraryStore((s) => s.playlists.find((p) => p.id === id));
  const { renamePlaylist, setRules, deletePlaylist, removeFromPlaylist, movePlaylistTrack } = useLibraryStore.getState();
  const [dialog, setDialog] = useState<"rename" | "rules" | null>(null);

  const findSongs = useSmartSongs();
  const rules = playlist?.rules;
  const smart = rules && findSongs(rules);
  const refs = id === null ? favorites : smart ?? playlist?.tracks;
  const entries = useMemo<SongEntry[]>(
    () => (smart ? asEntries(smart) : finder.resolve(refs ?? []).map(({ ref, track }) => (track ? { track } : { track: ref, lost: true }))),
    [finder, refs, smart]
  );
  if (!refs) return <Gone what="playlist" />;

  const name = playlist?.name ?? "Favorites";
  const found = entries.filter((e) => !e.lost).map((e) => e.track);
  const { show } = useMessageStore.getState();
  const remove = (indexes: number[]) => {
    const undo = removeFromPlaylist(id, indexes);
    if (undo) show(`Removed ${nameSongs(indexes.map((i) => refs[i]))} from ${id === null ? "favorites" : `“${name}”`}`, { undo });
  };
  const deleteIt = () => {
    if (!playlist) return;
    navigate({ type: "library", page: { kind: "playlists" } });
    const undo = deletePlaylist(playlist.id);
    if (undo) show(`Deleted “${name}”`, { undo });
  };
  return (
    <CoverPage track={id === null ? undefined : found[0]}>
      <PageHeader
        cover={<PlaylistCover favorites={id === null} track={found[0] ?? null} className={HEADER_COVER} />}
        kind={smart ? "Smart playlist" : "Playlist"}
        title={name}
        detail={`${count(refs.length, "song")} · ${totalTime(refs)}`}
      >
        <PlayButtons tracks={found} />
        {playlist && (
          <>
            <Button size="sm" variant="ghost" className="rounded-full" onClick={() => setDialog(smart ? "rules" : "rename")}><Pencil /> {smart ? "Edit" : "Rename"}</Button>
            <Button size="sm" variant="ghost" className="rounded-full" onClick={deleteIt}><Trash2 /> Delete</Button>
          </>
        )}
        {entries.length > 0 && (
          <Button size="sm" variant="ghost" className="rounded-full" title="Save as an M3U file for other players" onClick={() => void exportPlaylist(name, entries.map((e) => e.track))}>
            <FileUp /> Export
          </Button>
        )}
        {smart && <SongMenu tracks={smart} label={name} onNewPlaylist={onNewPlaylist} />}
      </PageHeader>

      {entries.length > 0 ? (
        <SongList
          songs={entries}
          onNewPlaylist={onNewPlaylist}
          onRemove={smart ? undefined : remove}
          onMove={smart ? undefined : (from, to) => movePlaylistTrack(id, from, to)}
        />
      ) : smart ? (
        <Empty icon={ListFilter} title="No songs match yet" text="Songs appear here by themselves when you play or add music that fits.">
          <Button size="sm" onClick={() => setDialog("rules")}><Pencil /> Edit</Button>
        </Empty>
      ) : (
        <Empty
          icon={id === null ? Heart : ListMusic}
          title={id === null ? "No favorites yet" : "This playlist is empty"}
          text="Open the ••• menu next to any song to add it here."
        >
          <Button size="sm" onClick={() => navigate({ type: "library", page: { kind: "songs" } })}>Browse songs</Button>
        </Empty>
      )}

      {dialog === "rename" && playlist && (
        <NameDialog title="Rename playlist" initial={name} action="Rename" onClose={() => setDialog(null)} onSubmit={(next) => renamePlaylist(playlist.id, next)} />
      )}
      {dialog === "rules" && rules && (
        <SmartPlaylistDialog
          initial={{ name, rules }}
          onClose={() => setDialog(null)}
          onSubmit={(nextName, nextRules) => {
            renamePlaylist(playlist.id, nextName);
            setRules(playlist.id, nextRules);
          }}
        />
      )}
    </CoverPage>
  );
}

/** Newer Android versions hide .lrc files from apps until someone picks their folder. */
function LyricsFolderRow() {
  const queryClient = useQueryClient();
  const [state, setState] = useState(getLyricsFolder);
  const [error, setError] = useState<string | null>(null);
  if (!state?.needed) return null;

  const update = () => {
    setState(getLyricsFolder());
    void queryClient.invalidateQueries({ queryKey: ["local-lyrics"] });
  };
  const choose = async () => {
    setError(null);
    try {
      if (await chooseLyricsFolder()) update();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <div className="space-y-1.5 text-sm">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="font-medium">Lyrics files</p>
          <p className="break-words text-xs text-muted-foreground">
            {state.folder ? `Glint uses the .lrc files in ${state.folder}.` : "Choose your music folder to use the .lrc files next to your songs."}
          </p>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button variant="outline" size="sm" onClick={() => void choose()}>{state.folder ? "Change" : "Choose folder"}</Button>
          {state.folder && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Stop using this folder"
              onClick={() => {
                getAndroidBridge()?.forgetLyricsFolder?.();
                update();
              }}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

function ManageDialog({ onClose }: { onClose: () => void }) {
  const { folders, status, includeShort, addFolders, removeFolder, refresh, setIncludeShort } = useLibraryStore();
  const hidden = useLibraryStore((s) => s.hidden.length);
  const isAndroid = isAndroidRuntime();
  const busy = status === "loading" || status === "scanning";
  const [removing, setRemoving] = useState<string | null>(null);
  const server = useServerStore((s) => s.server);
  const navigate = useAppStore((s) => s.navigate);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Manage library</DialogTitle>
          <DialogDescription>
            {isAndroid
              ? "Glint lists the music Android finds on this phone."
              : "Glint checks these folders each time it opens. Removing one doesn't delete any files."}
          </DialogDescription>
        </DialogHeader>
        {isAndroid ? (
          <label className="flex items-center justify-between gap-4 text-sm">
            <span>
              <span className="block font-medium">Show short clips</span>
              <span className="block text-xs text-muted-foreground">Include audio under 30 seconds.</span>
            </span>
            <Switch checked={includeShort} onCheckedChange={setIncludeShort} aria-label="Show short clips" />
          </label>
        ) : (
          <ul className="max-h-64 space-y-1.5 overflow-y-auto">
            {folders.length === 0 && <li className="text-sm text-muted-foreground">No folders yet.</li>}
            {folders.map((folder) => (
              <li key={folder} className="flex items-center gap-2 rounded-xl border px-3 py-2">
                <span className="min-w-0 flex-1 break-all text-xs">{folder}</span>
                <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={`Remove ${folder}`} onClick={() => setRemoving(folder)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        {removing !== null && (
          <ConfirmDialog
            title="Remove this folder?"
            description={`Songs in ${removing} will leave your library. The files aren't deleted, and you can add the folder again.`}
            action="Remove folder"
            onClose={() => setRemoving(null)}
            onConfirm={() => void removeFolder(removing)}
          />
        )}
        {!isAndroid && folders.length > 0 && (
          <div className="flex items-center justify-between gap-4 text-sm">
            <div className="min-w-0">
              <p className="font-medium">Duplicate songs</p>
              <p className="break-words text-xs text-muted-foreground">
                {hidden > 0 ? `${count(hidden, "copy is", "copies are")} hidden. ` : ""}Find songs you have more than once, and hide the extra copies.
              </p>
            </div>
            <Button variant="outline" size="sm" className="shrink-0" onClick={() => { onClose(); navigate({ type: "library", page: { kind: "duplicates" } }); }}>Open</Button>
          </div>
        )}
        <LyricsFolderRow />
        {canUseServer() && (
          <div className="flex items-center justify-between gap-4 text-sm">
            <div className="min-w-0">
              <p className="font-medium">Music server</p>
              <p className="break-words text-xs text-muted-foreground">{server ? `Connected to ${server.name}.` : "Play music from Downtify, Navidrome and other Subsonic servers."}</p>
            </div>
            <Button variant="outline" size="sm" className="shrink-0" onClick={() => { onClose(); navigate({ type: "settings", tab: "server" }); }}>{server ? "Open settings" : "Connect"}</Button>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void refresh()}>
            <RefreshCw className={cn(busy && "animate-spin")} /> {isAndroid ? "Refresh" : "Rescan"}
          </Button>
          {!isAndroid && <Button size="sm" disabled={busy} onClick={() => void addFolders()}><FolderPlus /> Add folder</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
