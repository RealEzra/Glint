import { compareText } from "@/lib/local/libraryIndex";
import type { LocalTrack } from "@/lib/local/types";

export interface LibraryFolder {
  key: string;
  name: string;
  path: string;
  /** From the library folder down to the one that holds this one. */
  parents: LibraryFolder[];
  folders: LibraryFolder[];
  /** Songs right in this folder, in the order of their file names. */
  songs: LocalTrack[];
  /** Every song in it, in the order it's shown: what's in its folders first, then its own songs. */
  tracks: LocalTrack[];
}

export interface FolderTree {
  /** The library folders. */
  top: LibraryFolder[];
  byKey: Map<string, LibraryFolder>;
}

const WINDOWS = /^(?:[a-z]:|\\\\)/i;

/** Songs on a server, on a phone or in the demo have no folder that anyone would recognize. */
export const isFilePath = (path: string) => WINDOWS.test(path) || path.startsWith("/");

// On Linux and macOS a "\" can be part of a name
const cut = (path: string) => Math.max(path.lastIndexOf("/"), WINDOWS.test(path) ? path.lastIndexOf("\\") : -1);
const parentOf = (path: string) => path.slice(0, Math.max(0, cut(path)));
const nameOf = (path: string) => path.slice(cut(path) + 1);
const trim = (path: string) => path.replace(WINDOWS.test(path) ? /[\\/]+$/ : /\/+$/, "");

/** Windows doesn't tell "Music" and "music" apart. */
const keyOf = (path: string) => (WINDOWS.test(path) ? path.replace(/\//g, "\\").toLowerCase() : path);
const separator = (path: string) => (WINDOWS.test(path) ? "\\" : "/");
const isInside = (key: string, root: string) => key.startsWith(root + separator(root));

/** Leaves out folders that are inside another one, so no song is listed twice. */
function outermost(paths: Iterable<string>): Map<string, string> {
  const kept = new Map<string, string>();
  const byKey = new Map([...paths].map((path) => [keyOf(path), path]));
  for (const key of [...byKey.keys()].sort((a, b) => a.length - b.length)) {
    let above = key;
    do above = parentOf(above);
    while (above && !kept.has(above));
    // A song at the very top of a Linux disk has the folder ""
    if (!above && !(key.startsWith("/") && kept.has(""))) kept.set(key, byKey.get(key)!);
  }
  return kept;
}

/** The library as it lies on the disk. Folders without songs are left out. */
export function buildFolders(tracks: readonly LocalTrack[], libraryFolders: readonly string[]): FolderTree {
  const songs = new Map<string, { path: string; songs: LocalTrack[] }>();
  for (const track of tracks) {
    if (!isFilePath(track.path)) continue;
    const path = parentOf(track.path);
    const key = keyOf(path);
    const found = songs.get(key);
    if (found) found.songs.push(track);
    else songs.set(key, { path, songs: [track] });
  }

  const chosen = outermost(libraryFolders.filter(isFilePath).map(trim));
  const chosenKeys = [...chosen.keys()];
  // Songs that were added one by one aren't in any library folder, so their own folder is at the top
  const loose = [...songs].filter(([key]) => !chosenKeys.some((root) => key === root || isInside(key, root))).map(([, { path }]) => path);
  const roots = new Map([...chosen, ...outermost(loose)]);

  const byKey = new Map<string, LibraryFolder>();
  const open = (key: string, path: string): LibraryFolder => {
    const known = byKey.get(key);
    if (known) return known;
    const isRoot = roots.has(key);
    const parent = isRoot ? null : open(parentOf(key), parentOf(path));
    const folder: LibraryFolder = {
      key,
      // A whole disk has no name of its own
      name: (/^[a-z]:$/i.test(path) ? "" : nameOf(path)) || path || "/",
      path: path || "/",
      parents: parent ? [...parent.parents, parent] : [],
      folders: [],
      songs: [],
      tracks: [],
    };
    parent?.folders.push(folder);
    byKey.set(key, folder);
    return folder;
  };
  for (const [key, { path, songs: own }] of songs) {
    const names = new Map(own.map((t) => [t, nameOf(t.path)]));
    open(key, path).songs = own.sort((a, b) => compareText(names.get(a)!, names.get(b)!));
  }

  const byName = (a: LibraryFolder, b: LibraryFolder) => compareText(a.name, b.name) || compareText(a.path, b.path);
  const finish = (folder: LibraryFolder) => {
    folder.folders.sort(byName);
    folder.folders.forEach(finish);
    folder.tracks = [...folder.folders.flatMap((f) => f.tracks), ...folder.songs];
  };
  const top = [...roots.keys()].flatMap((key) => byKey.get(key) ?? []).sort(byName);
  top.forEach(finish);
  return { top, byKey };
}
