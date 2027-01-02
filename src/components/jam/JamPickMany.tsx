import { useMemo, useState } from "react";
import { Check, ChevronLeft, Folder, Heart, ListMusic, Plus } from "lucide-react";
import { JamPickSong } from "@/components/jam/JamPickSong";
import { LocalCover } from "@/components/library/LocalCover";
import { useAllPlaylists } from "@/components/library/useAllPlaylists";
import { useTrackFinder } from "@/components/library/useLibrary";
import { Button } from "@/components/ui/button";
import { addLabel, roomFor } from "@/lib/jam/pickMany";
import { toShared } from "@/lib/jam/player";
import { readSong } from "@/lib/jam/protocol";
import { buildFolders, type LibraryFolder } from "@/lib/local/folders";
import { buildAlbums, compareText, textMatches } from "@/lib/local/libraryIndex";
import type { LocalTrack } from "@/lib/local/types";
import { useJamStore } from "@/store/jamStore";
import { useLibraryStore } from "@/store/libraryStore";

export type PickKind = "albums" | "folders" | "playlists";

/** More than this is slow to draw, and searching is quicker than scrolling. */
const SHOWN = 100;
const SONGS_SHOWN = 300;
const count = (n: number) => `${n} ${n === 1 ? "song" : "songs"}`;

interface Group {
  key: string;
  name: string;
  /** Such as the artist. */
  by?: string;
  icon?: React.ReactNode;
  /** In the order they play. */
  tracks: readonly LocalTrack[];
  /** Folders can be in folders. */
  groups?: Group[];
  /** What's right in it, when there are folders too. */
  songs?: readonly LocalTrack[];
}

const fromFolder = (folder: LibraryFolder): Group => ({
  key: folder.key,
  name: folder.name,
  icon: <Folder />,
  tracks: folder.tracks,
  groups: folder.folders.map(fromFolder),
  songs: folder.songs,
});

/** Only what a Jam takes, which is no songs of a few seconds and none whose file is gone. */
const fitting = (tracks: readonly LocalTrack[]) => tracks.filter((t) => !t.missing && readSong(toShared(t)));

function useAlbums(tracks: LocalTrack[]): Group[] {
  return useMemo(
    () => buildAlbums(tracks).map(({ key, title, artist, tracks }) => ({ key, name: title, by: artist, tracks })).sort((a, b) => compareText(a.name, b.name)),
    [tracks]
  );
}

function useFolders(tracks: LocalTrack[]): { top: Group[]; all: Group[] } {
  const folders = useLibraryStore((s) => s.folders);
  return useMemo(() => {
    const tree = buildFolders(tracks, folders);
    const top = tree.top.map(fromFolder);
    // A single library folder is only one more click
    const only = top.length === 1 && top[0].groups!.length > 0 ? top[0].groups! : top;
    const all = (groups: Group[]): Group[] => groups.flatMap((g) => [g, ...all(g.groups ?? [])]);
    return { top: only, all: all(top) };
  }, [tracks, folders]);
}

function usePlaylists(): Group[] {
  const playlists = useAllPlaylists();
  const finder = useTrackFinder();
  return useMemo(
    () => playlists.map(({ id, name, tracks }) => ({
      key: id ?? "favorites",
      name,
      icon: id === null ? <Heart /> : <ListMusic />,
      tracks: finder.resolve(tracks).flatMap(({ track }) => track ?? []),
    })),
    [playlists, finder]
  );
}

interface PickManyProps {
  tracks: LocalTrack[];
  query: string;
  added: ReadonlySet<string>;
  onAdd: (key: string, tracks: LocalTrack[]) => void;
}

// Each has a list of its own, so only the open one is put together
const Albums = (props: PickManyProps) => {
  const groups = useAlbums(props.tracks);
  return <Groups {...props} groups={groups} all={groups} none="No albums found" />;
};
const Folders = (props: PickManyProps) => {
  const { top, all } = useFolders(props.tracks);
  return <Groups {...props} groups={top} all={all} none="No folders found" />;
};
const Playlists = (props: PickManyProps) => {
  const groups = usePlaylists();
  return <Groups {...props} groups={groups} all={groups} none="No playlists found" />;
};

export function JamPickMany({ kind, ...props }: PickManyProps & { kind: PickKind }) {
  const List = kind === "albums" ? Albums : kind === "folders" ? Folders : Playlists;
  return <List {...props} />;
}

function Groups({ groups, all, none, query, added, onAdd }: PickManyProps & { groups: Group[]; all: Group[]; none: string }) {
  const [path, setPath] = useState<Group[]>([]);
  const room = useRoom();
  // Typing searches everything again
  const [openedFor, setOpenedFor] = useState(query);
  const open = query === openedFor ? path[path.length - 1] : undefined;
  const openGroup = (group: Group, from: Group[]) => {
    setPath([...from, group]);
    setOpenedFor(query);
  };
  if (open) {
    return <OpenGroup group={open} room={room} added={added} onAdd={onAdd} onOpen={(group) => openGroup(group, path)} onBack={() => setPath(path.slice(0, -1))} />;
  }
  const found = query.trim() ? all.filter((g) => textMatches(query, g.name, g.by ?? "")) : groups;
  return (
    <ul className="-mx-2 min-h-0 flex-1 overflow-y-auto">
      <GroupRows groups={found.slice(0, SHOWN)} room={room} added={added} onAdd={onAdd} onOpen={(group) => openGroup(group, [])} />
      {found.length > SHOWN && <li className="px-2 py-3 text-center text-xs text-muted-foreground">{found.length - SHOWN} more. Search to find them.</li>}
      {found.length === 0 && <li className="px-2 py-6 text-center text-sm text-muted-foreground">{none}</li>}
    </ul>
  );
}

const useRoom = () => {
  const queue = useJamStore((s) => s.queue);
  const you = useJamStore((s) => s.you);
  return roomFor(queue, you);
};

interface RowsProps {
  room: number;
  added: ReadonlySet<string>;
  onAdd: PickManyProps["onAdd"];
  onOpen: (group: Group) => void;
}

function GroupRows({ groups, ...rest }: RowsProps & { groups: readonly Group[] }) {
  return groups.map((group) => <GroupRow key={group.key} group={group} {...rest} />);
}

function GroupRow({ group, room, added, onAdd, onOpen }: RowsProps & { group: Group }) {
  const { key, name, by, icon, tracks } = group;
  const done = added.has(key);
  const songs = count(tracks.length);
  const add = () => {
    const fit = fitting(tracks);
    // What doesn't fit is said before anything is added
    if (fit.length === 0 || fit.length > room) onOpen(group);
    else onAdd(key, fit);
  };
  return (
    <li className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-accent/50">
      <button type="button" className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left" onClick={() => onOpen(group)}>
        {icon || !tracks[0]
          ? <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary/15 text-primary [&_svg]:h-4 [&_svg]:w-4">{icon ?? <ListMusic />}</span>
          : <LocalCover track={tracks[0]} className="h-10 w-10 rounded-md" />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{name}</span>
          <span className="block truncate text-xs text-muted-foreground">{by ? `${by} · ${songs}` : songs}</span>
        </span>
      </button>
      <Button variant="ghost" size="icon-sm" className="rounded-full" disabled={tracks.length === 0} aria-label={done ? `Add ${name} again` : `Add ${name}, ${songs}`} onClick={add}>
        {done ? <Check className="text-primary" /> : <Plus />}
      </Button>
    </li>
  );
}

function OpenGroup({ group, room, added, onAdd, onOpen, onBack }: RowsProps & { group: Group; onBack: () => void }) {
  const fit = useMemo(() => fitting(group.tracks), [group]);
  const songs = group.songs ?? group.tracks;
  const left = group.tracks.length - fit.length;
  return (
    <>
      <div className="flex items-center gap-2">
        <Button autoFocus variant="ghost" size="icon-sm" className="-ml-1.5 shrink-0 rounded-full" aria-label="Back" onClick={onBack}><ChevronLeft /></Button>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold">{group.name}</h3>
          <p className="truncate text-xs text-muted-foreground">{group.by ?? count(group.tracks.length)}</p>
        </div>
        {fit.length > 0 && room > 0 && (
          <Button size="sm" className="shrink-0" onClick={() => onAdd(group.key, fit.slice(0, room))}>
            {added.has(group.key) ? <Check /> : <Plus />} {addLabel(fit.length, room)}
          </Button>
        )}
      </div>
      {room === 0 && <p role="status" className="text-sm">There's no room in the queue right now. Wait until some songs have played.</p>}
      {left > 0 && <p className="text-xs text-muted-foreground">{count(left)} can't be added. Songs in a Jam can be from 5 seconds to 6 hours long.</p>}
      <ul aria-label={group.name} className="-mx-2 min-h-0 flex-1 overflow-y-auto">
        {group.groups && <GroupRows groups={group.groups} room={room} added={added} onAdd={onAdd} onOpen={onOpen} />}
        {songs.slice(0, SONGS_SHOWN).map((track, i) => <JamPickSong key={`${i} ${track.path}`} track={track} added={added.has(track.path)} onAdd={() => onAdd(track.path, [track])} />)}
        {songs.length > SONGS_SHOWN && <li className="px-2 py-3 text-center text-xs text-muted-foreground">And {count(songs.length - SONGS_SHOWN)} more</li>}
        {group.tracks.length === 0 && <li className="px-2 py-6 text-center text-sm text-muted-foreground">No songs here</li>}
      </ul>
    </>
  );
}
