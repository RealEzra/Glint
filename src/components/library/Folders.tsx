import { useMemo } from "react";
import { ChevronRight, Folder, Play, Shuffle } from "lucide-react";
import { CoverPage } from "@/components/library/CoverPage";
import { ListToolbar } from "@/components/library/ListToolbar";
import { count, HEADER_COVER, PageHeader, PlayButtons, totalTime } from "@/components/library/PageHeader";
import { SongList } from "@/components/library/SongList";
import { SongMenu } from "@/components/library/SongMenu";
import { VirtualRows } from "@/components/library/VirtualRows";
import { Button } from "@/components/ui/button";
import type { LibraryFolder } from "@/lib/local/folders";
import type { LocalTrack } from "@/lib/local/types";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

type NewPlaylist = (tracks: LocalTrack[]) => void;

function useOpenFolder() {
  const navigate = useAppStore((s) => s.navigate);
  return (folder: LibraryFolder) => navigate({ type: "library", page: { kind: "folder", key: folder.key } });
}

/** The library folders, or what's in it when there's only one. */
export function FoldersPage({ top, onNewPlaylist }: { top: LibraryFolder[]; onNewPlaylist: NewPlaylist }) {
  const all = useMemo(() => top.flatMap((f) => f.tracks), [top]);
  const only = top.length === 1 ? top[0] : null;
  return (
    <>
      <ListToolbar>
        <PlayButtons tracks={all} />
        <SongMenu tracks={all} label={only?.name ?? "all folders"} onNewPlaylist={onNewPlaylist} />
        <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground" title={only?.path}>{only?.path}</span>
      </ListToolbar>
      {only ? <Contents folder={only} onNewPlaylist={onNewPlaylist} /> : <FolderRows folders={top} onNewPlaylist={onNewPlaylist} showPath />}
    </>
  );
}

export function FolderPage({ folder, onNewPlaylist }: { folder: LibraryFolder; onNewPlaylist: NewPlaylist }) {
  const navigate = useAppStore((s) => s.navigate);
  const open = useOpenFolder();
  return (
    <CoverPage track={folder.tracks[0]}>
      <nav aria-label="Folders above this one" className="-mx-1.5 flex flex-wrap items-center text-sm text-muted-foreground">
        {[null, ...folder.parents].map((parent) => (
          <span key={parent?.key ?? ""} className="flex min-w-0 items-center">
            <button
              type="button"
              onClick={() => (parent ? open(parent) : navigate({ type: "library", page: { kind: "folders" } }))}
              className="max-w-64 cursor-pointer truncate rounded-md px-1.5 py-1 hover:bg-accent/60 hover:text-foreground"
            >
              {parent?.name ?? "Folders"}
            </button>
            <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0" />
          </span>
        ))}
      </nav>
      <PageHeader
        cover={<span className={cn(HEADER_COVER, "flex shrink-0 items-center justify-center bg-muted text-muted-foreground")}><Folder aria-hidden className="h-1/3 w-1/3" /></span>}
        kind="Folder"
        title={folder.name}
        detail={`${count(folder.tracks.length, "song")} · ${totalTime(folder.tracks)}`}
      >
        <PlayButtons tracks={folder.tracks} />
        <SongMenu tracks={folder.tracks} label={folder.name} onNewPlaylist={onNewPlaylist} />
      </PageHeader>
      <Contents folder={folder} onNewPlaylist={onNewPlaylist} />
    </CoverPage>
  );
}

function Contents({ folder, onNewPlaylist }: { folder: LibraryFolder; onNewPlaylist: NewPlaylist }) {
  const entries = useMemo(() => folder.songs.map((track) => ({ track })), [folder]);
  return (
    <>
      {folder.folders.length > 0 && <FolderRows folders={folder.folders} onNewPlaylist={onNewPlaylist} />}
      {entries.length > 0 && <SongList songs={entries} onNewPlaylist={onNewPlaylist} />}
    </>
  );
}

/** Folders with buttons to play them. */
export function FolderRows({ folders, onNewPlaylist, showPath, showParent }: {
  folders: LibraryFolder[]; onNewPlaylist: NewPlaylist;
  /** Library folders can have the same name. */
  showPath?: boolean;
  /** Search results come from anywhere. */
  showParent?: boolean;
}) {
  const open = useOpenFolder();
  const playLocalTracks = usePlayerStore((s) => s.playLocalTracks);
  return (
    <VirtualRows
      count={folders.length}
      rowHeight={60}
      renderRow={(i) => {
        const folder = folders[i];
        if (!folder) return null;
        const playable = folder.tracks.filter((t) => !t.missing);
        const place = showPath ? folder.path : showParent ? folder.parents.map((p) => p.name).join(" › ") : "";
        const play = (shuffle: boolean) => void playLocalTracks(playable, { shuffle });
        return (
          <div className="flex h-[56px] items-center gap-0.5 rounded-xl pr-1 hover:bg-accent/60">
            <button type="button" onClick={() => open(folder)} className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl pl-2 text-left">
              <span className="list-cover flex h-10 w-10 shrink-0 items-center justify-center bg-muted text-muted-foreground"><Folder aria-hidden className="h-5 w-5" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium" title={folder.name}>{folder.name}</span>
                <span className="block truncate text-xs text-muted-foreground" title={place || undefined}>
                  {folder.folders.length > 0 && `${count(folder.folders.length, "folder")} · `}{count(folder.tracks.length, "song")}{place && ` · ${place}`}
                </span>
              </span>
            </button>
            <Button variant="ghost" size="icon-sm" className="h-8 w-8 shrink-0 rounded-full" disabled={playable.length === 0} aria-label={`Play ${folder.name}`} title="Play" onClick={() => play(false)}>
              <Play className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon-sm" className="h-8 w-8 shrink-0 rounded-full" disabled={playable.length === 0} aria-label={`Shuffle ${folder.name}`} title="Shuffle" onClick={() => play(true)}>
              <Shuffle className="h-4 w-4" />
            </Button>
            <SongMenu tracks={folder.tracks} label={folder.name} onNewPlaylist={onNewPlaylist} />
          </div>
        );
      }}
    />
  );
}
