import { useEffect, useMemo, useRef, useState } from "react";
import type { SongEntry } from "@/components/library/SongList";
import type { LocalTrack } from "@/lib/local/types";

const LONG_PRESS_MS = 450;
/** A finger that moves further than this is scrolling. */
const STILL_PX = 10;

/**
 * Picking several songs in a list. Starts with a long press, Ctrl or Shift and a click, or "Select" in
 * a song's menu, and ends when nothing is picked anymore.
 */
export function useSongSelection(songs: SongEntry[]) {
  const [paths, setPaths] = useState<ReadonlySet<string>>(new Set());
  const anchor = useRef<number | null>(null);
  const press = useRef<{ x: number; y: number; timer: number; held: boolean } | null>(null);

  // Songs can leave the list while they're picked
  const indexes = useMemo(
    () => (paths.size === 0 ? [] : songs.flatMap((s, i) => (paths.has(s.track.path) ? [i] : []))),
    [songs, paths]
  );
  const selecting = indexes.length > 0;
  const clear = () => setPaths(new Set());

  const toggle = (index: number) => {
    const { path } = songs[index].track;
    const next = new Set(paths);
    if (!next.delete(path)) next.add(path);
    anchor.current = index;
    setPaths(next);
  };
  /** Picks everything from the last song that was clicked up to this one. */
  const extend = (index: number) => {
    const from = selecting && anchor.current !== null ? anchor.current : index;
    const range = songs.slice(Math.min(from, index), Math.max(from, index) + 1);
    anchor.current = index;
    setPaths(new Set([...paths, ...range.map((s) => s.track.path)]));
  };

  useEffect(() => {
    if (!selecting) return;
    // Android's Back arrives as Escape too
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      clear();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selecting]);

  const endPress = () => window.clearTimeout(press.current?.timer);
  useEffect(() => endPress, []);

  const rowProps = (index: number, play: () => void) => ({
    ...(selecting && { role: "checkbox", "aria-checked": paths.has(songs[index].track.path) }),
    onClick: (e: React.MouseEvent) => {
      // Letting go after a long press isn't a tap
      if (press.current?.held) press.current = null;
      else if (e.shiftKey) extend(index);
      else if (selecting || e.ctrlKey || e.metaKey) toggle(index);
      else play();
    },
    onPointerDown: (e: React.PointerEvent) => {
      endPress();
      press.current = null;
      if (e.pointerType !== "touch" || selecting) return;
      const timer = window.setTimeout(() => {
        if (press.current) press.current.held = true;
        toggle(index);
      }, LONG_PRESS_MS);
      press.current = { x: e.clientX, y: e.clientY, timer, held: false };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const p = press.current;
      if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > STILL_PX) endPress();
    },
    onPointerUp: endPress,
    onPointerCancel: endPress,
    // The phone's own long-press menu would get in the way
    onContextMenu: (e: React.MouseEvent) => press.current && e.preventDefault(),
  });

  return {
    selecting,
    indexes,
    /** Without the ones whose file is gone. */
    tracks: indexes.filter((i) => !songs[i].lost).map((i) => songs[i].track),
    has: (track: LocalTrack) => paths.has(track.path),
    toggle,
    selectAll: () => setPaths(new Set(songs.map((s) => s.track.path))),
    clear,
    rowProps,
  };
}

export type SongSelection = ReturnType<typeof useSongSelection>;
