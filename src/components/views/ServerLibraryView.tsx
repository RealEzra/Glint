import { useEffect, useId, useMemo, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient, type UseInfiniteQueryResult } from "@tanstack/react-query";
import { ChevronRight, CloudOff, Loader2, Music, Play, RefreshCw, Search, Server, Shuffle, X } from "lucide-react";
import { CoverPage } from "@/components/library/CoverPage";
import { LibraryTabs } from "@/components/library/LibraryTabs";
import { LibrarySource } from "@/components/library/LibrarySource";
import { ListToolbar, SortMenu } from "@/components/library/ListToolbar";
import { LocalCover } from "@/components/library/LocalCover";
import { NameDialog } from "@/components/library/NameDialog";
import { count, HEADER_COVER, PageHeader, PlayButtons, totalTime } from "@/components/library/PageHeader";
import { SongList } from "@/components/library/SongList";
import { SongMenu } from "@/components/library/SongMenu";
import { VirtualRows } from "@/components/library/VirtualRows";
import { AlbumGrid, Empty } from "@/components/views/LibraryView";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { recallPage, rememberPage } from "@/hooks/usePageMemory";
import { textMatches } from "@/lib/local/libraryIndex";
import type { LocalTrack } from "@/lib/local/types";
import {
  fetchAlbum, fetchAlbums, fetchArtist, fetchArtists, fetchMatches, fetchPlaylist, fetchPlaylists, fetchRandomSongs, fetchSongs,
  fetchSongsOfAlbums, type ServerAlbumSort, toServerError,
} from "@/lib/server/request";
import { isOnServer } from "@/lib/server/serverSong";
import type { ServerAlbum } from "@/lib/server/subsonic";
import { cn } from "@/lib/utils";
import { type ServerPage, useAppStore } from "@/store/appStore";
import { useLibraryStore } from "@/store/libraryStore";
import { nameSongs, useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";
import { canUseServer, useServerStore } from "@/store/serverStore";

const TABS = [
  { kind: "albums", label: "Albums" },
  { kind: "artists", label: "Artists" },
  { kind: "songs", label: "Songs" },
  { kind: "playlists", label: "Playlists" },
] as const;

const SORTS: { id: ServerAlbumSort; label: string }[] = [
  { id: "title", label: "Title" },
  { id: "artist", label: "Artist" },
  { id: "year", label: "Newest" },
  { id: "added", label: "Recently added" },
];
const SORT_KEY = "glint_server_album_sort";

const open = (page: ServerPage) => useAppStore.getState().navigate({ type: "library", page: { kind: "server", page } });

/** The same for everything asked from the server. A server at home also answers without internet. */
const LISTS = { networkMode: "always", retry: false, staleTime: 5 * 60_000, gcTime: 15 * 60_000 } as const;
const useList = <T,>(key: unknown[], fetch: () => Promise<T>, enabled = true) =>
  useQuery({ queryKey: ["music-server", ...key], queryFn: fetch, enabled, ...LISTS });

function usePages<T>(key: unknown[], fetch: (page: number) => Promise<{ items: T[]; more: boolean }>) {
  const pages = useInfiniteQuery({
    queryKey: ["music-server", ...key],
    queryFn: ({ pageParam }) => fetch(pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.more ? all.length : undefined),
    ...LISTS,
  });
  const items = useMemo(() => pages.data?.pages.flatMap((p) => p.items) ?? [], [pages.data]);
  return { pages, items };
}

/** The search text once someone stops typing, so the server isn't asked for every letter. */
function useSettled(text: string): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(text), 300);
    return () => window.clearTimeout(timer);
  }, [text]);
  return text ? settled : "";
}

interface PageProps {
  server: string;
  onNewPlaylist: (tracks: LocalTrack[]) => void;
}

/** Music on the connected server. Its lists come from there a page at a time and aren't part of the library here. */
export function ServerLibraryView({ page }: { page: ServerPage }) {
  const server = useServerStore((s) => s.server);
  const loaded = useServerStore((s) => s.loaded);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const route = useAppStore((s) => s.route);
  const [query, setQuery] = useState(() => recallPage(route)?.query ?? "");
  // The same as in the library here: going back also brings back what was searched for
  const [shownRoute, setShownRoute] = useState(route);
  if (route !== shownRoute) {
    setShownRoute(route);
    setQuery(recallPage(route)?.query ?? query);
  }
  useEffect(() => rememberPage(route, { query }), [route, query]);
  const search = useSettled(query.trim());
  const [naming, setNaming] = useState<LocalTrack[] | null>(null);
  const tabsId = useId();

  if (!server) {
    return (
      <div className="mx-auto max-w-6xl p-4 sm:p-6">
        {!loaded && canUseServer() ? (
          <Empty icon={Loader2} spin title="Loading..." />
        ) : (
          <Empty icon={Server} title="No music server connected" text="Play music from Downtify, Navidrome and other Subsonic servers.">
            <Button size="sm" onClick={() => useAppStore.getState().navigate({ type: "settings", tab: "server" })}>Open settings</Button>
          </Empty>
        )}
      </div>
    );
  }

  const props: PageProps = { server: server.key, onNewPlaylist: setNaming };
  const renderPage = () => {
    switch (page.kind) {
      case "album":
        return <AlbumPage id={page.id} {...props} />;
      case "artist":
        return <ArtistPage id={page.id} {...props} />;
      case "playlist":
        return <PlaylistPage id={page.id} {...props} />;
      case "playlists":
        return <PlaylistsPage search={search} {...props} />;
      default:
        if (search) return <SearchResults search={search} {...props} />;
        if (page.kind === "songs") return <SongsPage {...props} />;
        return page.kind === "artists" ? <ArtistsPage {...props} /> : <AlbumsPage {...props} />;
    }
  };

  const isTab = TABS.some((t) => t.kind === page.kind);
  return (
    <div className="library-root">
      <div className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
        {isTab && (
          <>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Library</h1>
              <p className="text-sm text-muted-foreground">Music on {server.name}</p>
            </div>
            <LibrarySource shown="server" />
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <LibraryTabs id={tabsId} label={server.name} tabs={TABS} value={page.kind} onChange={(kind) => open({ kind })} className="grid-cols-4" />
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={query} onChange={(e) => setQuery(e.target.value)} aria-label={`Search ${server.name}`} placeholder={`Search ${server.name}`} className="pl-9 pr-9" />
                {query && (
                  <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </>
        )}

        <div
          key={`${server.key} ${JSON.stringify(page)}`}
          className="library-page space-y-4"
          {...(isTab && { role: "tabpanel", id: `${tabsId}-panel`, "aria-labelledby": `${tabsId}-${page.kind}` })}
        >
          {renderPage()}
        </div>

        {naming && (
          <NameDialog
            title="New playlist"
            action="Create"
            onClose={() => setNaming(null)}
            onSubmit={(name) => {
              if (createPlaylist(name, naming)) useMessageStore.getState().show(`Added ${nameSongs(naming)} to “${name}”`);
            }}
          />
        )}
      </div>
    </div>
  );
}

const Loading = () => <Empty icon={Loader2} spin title="Loading..." />;

function Failed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { kind, message } = toServerError(error);
  return (
    <Empty icon={kind === "missing" ? Music : CloudOff} title={kind === "missing" ? "This isn't on the server anymore" : "Your music server can't be used right now"} text={kind === "missing" ? undefined : message}>
      <Button size="sm" onClick={onRetry}><RefreshCw /> Try again</Button>
    </Empty>
  );
}

/** Loads the next page when the end of the list comes near. */
function More({ pages }: { pages: Pick<UseInfiniteQueryResult<{ pages: unknown[] }>, "hasNextPage" | "isFetchingNextPage" | "isFetchNextPageError" | "fetchNextPage" | "data"> }) {
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, data } = pages;
  const [end, setEnd] = useState<HTMLElement | null>(null);
  const loaded = data?.pages.length;
  useEffect(() => {
    if (!end || !hasNextPage || isFetchingNextPage || isFetchNextPageError) return;
    // A new observer also reports an end that's already in view
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && void fetchNextPage(), { rootMargin: "1200px" });
    observer.observe(end);
    return () => observer.disconnect();
  }, [end, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, loaded]);
  if (!hasNextPage) return null;
  return (
    <div ref={setEnd} className="flex h-14 items-center justify-center text-sm text-muted-foreground">
      {isFetchNextPageError ? (
        <Button variant="outline" size="sm" onClick={() => void fetchNextPage()}><RefreshCw /> Load more</Button>
      ) : (
        <Loader2 aria-label="Loading more" className="h-4 w-4 animate-spin" />
      )}
    </div>
  );
}

function Albums({ server, albums }: { server: string; albums: ServerAlbum[] }) {
  const queries = useQueryClient();
  const cards = useMemo(() => albums.map(({ id, name, artist, year, cover }) => ({ key: id, title: name, artist, year, tracks: [cover] })), [albums]);
  const playing = usePlayerStore((s) => (s.localActive && isOnServer(s.track?.queueUid ?? "", server) ? s.track : null));
  // The player only knows the name of the album a song is from
  const playingKey = playing ? albums.find((a) => a.name === playing.album && playing.artist.includes(a.artist))?.id : undefined;
  const play = (id: string) =>
    orSayWhy(() =>
      usePlayerStore.getState().playWhenLoaded(
        async () => (await queries.fetchQuery({ queryKey: ["music-server", server, "album", id], queryFn: () => fetchAlbum(server, id), ...LISTS })).tracks,
        { shuffle: false }
      )
    );
  return <AlbumGrid albums={cards} onOpen={(id) => open({ kind: "album", id })} onPlay={play} playingKey={playingKey} />;
}

function Rows({ rows, round, onOpen }: { rows: { id: string; name: string; detail: string; cover: LocalTrack }[]; round?: boolean; onOpen: (id: string) => void }) {
  return (
    <VirtualRows
      count={rows.length}
      rowHeight={60}
      renderRow={(i) => {
        const row = rows[i];
        return row && (
          <button type="button" onClick={() => onOpen(row.id)} className="flex h-[56px] w-full cursor-pointer items-center gap-3 rounded-xl px-2 text-left hover:bg-accent/60">
            <LocalCover track={row.cover} className={cn("h-10 w-10", round ? "rounded-full" : "list-cover")} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{row.name}</span>
              <span className="block text-xs text-muted-foreground">{row.detail}</span>
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </button>
        );
      }}
    />
  );
}

const artistRow = <T extends { albumCount: number }>(artist: T) => ({ ...artist, detail: artist.albumCount > 0 ? count(artist.albumCount, "album") : "" });

function AlbumsPage({ server }: PageProps) {
  const [sort, setSort] = useState<ServerAlbumSort>(() => (SORTS.find((s) => s.id === localStorage.getItem(SORT_KEY)) ?? SORTS[0]).id);
  const { pages, items } = usePages([server, "albums", sort], (page) => fetchAlbums(server, sort, page));
  return (
    <>
      <ListToolbar>
        <span className="flex-1" />
        <SortMenu
          options={SORTS}
          value={sort}
          onChange={(next) => {
            setSort(next);
            localStorage.setItem(SORT_KEY, next);
          }}
        />
      </ListToolbar>
      {pages.isPending ? <Loading /> : items.length === 0 && pages.isError ? <Failed error={pages.error} onRetry={() => void pages.refetch()} /> : <Albums server={server} albums={items} />}
      <More pages={pages} />
    </>
  );
}

function ArtistsPage({ server }: PageProps) {
  const artists = useList([server, "artists"], () => fetchArtists(server));
  const rows = useMemo(() => artists.data?.map(artistRow) ?? [], [artists.data]);
  if (artists.isPending) return <Loading />;
  if (!artists.data) return <Failed error={artists.error} onRetry={() => void artists.refetch()} />;
  if (rows.length === 0) return <Empty icon={Music} title="No artists on this server yet" />;
  return <Rows round rows={rows} onOpen={(id) => open({ kind: "artist", id })} />;
}

/** Shows errors from a button where people see them on every screen. */
async function orSayWhy(work: () => Promise<void>) {
  try {
    await work();
  } catch (err) {
    usePlayerStore.setState({ actionError: toServerError(err).message });
  }
}

function SongsPage({ server, onNewPlaylist }: PageProps) {
  const { pages, items } = usePages([server, "songs"], (page) => fetchSongs(server, "", page));
  const playWhenLoaded = usePlayerStore((s) => s.playWhenLoaded);
  const entries = useMemo(() => items.map((track) => ({ track })), [items]);
  if (pages.isPending) return <Loading />;
  if (items.length === 0) {
    if (pages.isError) return <Failed error={pages.error} onRetry={() => void pages.refetch()} />;
    return <Empty icon={Music} title="No songs to list" text="The server is empty, or it only lists songs when you search. Albums and artists still work." />;
  }
  return (
    <>
      <ListToolbar>
        <Button size="sm" variant="secondary" className="rounded-full" onClick={() => void orSayWhy(() => playWhenLoaded(() => fetchRandomSongs(server), { shuffle: true }))}>
          <Shuffle /> Shuffle songs
        </Button>
      </ListToolbar>
      <SongList songs={entries} onNewPlaylist={onNewPlaylist} />
      <More pages={pages} />
    </>
  );
}

function SearchResults({ server, search, onNewPlaylist }: PageProps & { search: string }) {
  const matches = useList([server, "matches", search], () => fetchMatches(server, search));
  const { pages, items } = usePages([server, "songs", search], (page) => fetchSongs(server, search, page));
  const entries = useMemo(() => items.map((track) => ({ track })), [items]);
  const { albums = [], artists = [] } = matches.data ?? {};
  if (pages.isPending || matches.isPending) return <Loading />;
  if (pages.isError && items.length === 0) return <Failed error={pages.error} onRetry={() => void pages.refetch()} />;
  if (items.length + albums.length + artists.length === 0) return <p className="py-12 text-center text-sm text-muted-foreground">Nothing matches “{search}”.</p>;
  return (
    <div className="space-y-6">
      {artists.length > 0 && <Section title="Artists"><Rows round rows={artists.map(artistRow)} onOpen={(id) => open({ kind: "artist", id })} /></Section>}
      {albums.length > 0 && <Section title="Albums"><Albums server={server} albums={albums} /></Section>}
      {items.length > 0 && <Section title="Songs"><SongList songs={entries} onNewPlaylist={onNewPlaylist} /><More pages={pages} /></Section>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-2">
      <h2 className="text-base font-bold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

function AlbumPage({ server, id, onNewPlaylist }: PageProps & { id: string }) {
  const found = useList([server, "album", id], () => fetchAlbum(server, id));
  const entries = useMemo(() => found.data?.tracks.map((track) => ({ track })) ?? [], [found.data]);
  if (found.isPending) return <Loading />;
  if (!found.data) return <Failed error={found.error} onRetry={() => void found.refetch()} />;
  const { album, tracks } = found.data;
  return (
    <CoverPage track={album.cover}>
      <PageHeader
        cover={<LocalCover track={album.cover} className={HEADER_COVER} />}
        kind="Album"
        title={album.name}
        detail={[album.artist, album.year || null, count(tracks.length, "song"), totalTime(tracks)].filter(Boolean).join(" · ")}
      >
        <PlayButtons tracks={tracks} />
        {album.artistId && <Button size="sm" variant="ghost" className="rounded-full" onClick={() => open({ kind: "artist", id: album.artistId! })}>Go to artist</Button>}
        {tracks.length > 0 && <SongMenu tracks={tracks} label={album.name} onNewPlaylist={onNewPlaylist} />}
      </PageHeader>
      <SongList songs={entries} numbered onNewPlaylist={onNewPlaylist} />
    </CoverPage>
  );
}

function ArtistPage({ server, id }: PageProps & { id: string }) {
  const found = useList([server, "artist", id], () => fetchArtist(server, id));
  const playWhenLoaded = usePlayerStore((s) => s.playWhenLoaded);
  const [busy, setBusy] = useState(false);
  if (found.isPending) return <Loading />;
  if (!found.data) return <Failed error={found.error} onRetry={() => void found.refetch()} />;
  const { artist, albums } = found.data;
  const play = async (shuffle: boolean) => {
    setBusy(true);
    await orSayWhy(() => playWhenLoaded(() => fetchSongsOfAlbums(server, albums), { shuffle }));
    setBusy(false);
  };
  return (
    <CoverPage track={artist.cover}>
      <PageHeader cover={<LocalCover track={artist.cover} className={cn(HEADER_COVER, "rounded-full")} />} kind="Artist" title={artist.name} detail={count(albums.length, "album")}>
        <Button size="sm" className="rounded-full" disabled={busy || albums.length === 0} onClick={() => void play(false)}>
          {busy ? <Loader2 className="animate-spin" /> : <Play className="fill-current" />} Play
        </Button>
        <Button size="sm" variant="secondary" className="rounded-full" disabled={busy || albums.length === 0} onClick={() => void play(true)}><Shuffle /> Shuffle</Button>
      </PageHeader>
      <Albums server={server} albums={albums} />
    </CoverPage>
  );
}

function PlaylistsPage({ server, search }: PageProps & { search: string }) {
  const playlists = useList([server, "playlists"], () => fetchPlaylists(server));
  const rows = useMemo(
    () => (playlists.data ?? []).filter((p) => !search || textMatches(search, p.name)).map((p) => ({ ...p, detail: count(p.songCount, "song") })),
    [playlists.data, search]
  );
  if (playlists.isPending) return <Loading />;
  if (!playlists.data) return <Failed error={playlists.error} onRetry={() => void playlists.refetch()} />;
  if (rows.length === 0) {
    return search
      ? <p className="py-12 text-center text-sm text-muted-foreground">Nothing matches “{search}”.</p>
      : <Empty icon={Music} title="No playlists on this server" text="Playlists you make in Glint can have its songs too. They're under On this computer." />;
  }
  return <Rows rows={rows} onOpen={(id) => open({ kind: "playlist", id })} />;
}

function PlaylistPage({ server, id, onNewPlaylist }: PageProps & { id: string }) {
  const found = useList([server, "playlist", id], () => fetchPlaylist(server, id));
  const entries = useMemo(() => found.data?.tracks.map((track) => ({ track })) ?? [], [found.data]);
  if (found.isPending) return <Loading />;
  if (!found.data) return <Failed error={found.error} onRetry={() => void found.refetch()} />;
  const { playlist, tracks } = found.data;
  return (
    <CoverPage track={playlist.cover}>
      <PageHeader cover={<LocalCover track={playlist.cover} className={HEADER_COVER} />} kind="Playlist" title={playlist.name} detail={`${count(tracks.length, "song")} · ${totalTime(tracks)}`}>
        <PlayButtons tracks={tracks} />
        {tracks.length > 0 && <SongMenu tracks={tracks} label={playlist.name} onNewPlaylist={onNewPlaylist} />}
      </PageHeader>
      <SongList songs={entries} onNewPlaylist={onNewPlaylist} />
    </CoverPage>
  );
}
