import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "@/lib/runtime";

const ADDRESS = "/api/cover?id=";
/** The main window reads them from files, and phones may be asking too. */
const AT_ONCE = 3;
let running = 0;
const waiting: (() => Promise<void>)[] = [];

function next() {
  if (running >= AT_ONCE) return;
  const work = waiting.shift();
  if (!work) return;
  running++;
  void work().finally(() => {
    running--;
    next();
  });
}

/** What an `<img>` can show for a cover from the shared library. Glint's own windows can't use the server's addresses, so they ask for the picture. */
export function useRemoteCover(cover: string | null): string | null {
  const id = isTauriRuntime() && cover?.startsWith(ADDRESS) ? cover.slice(ADDRESS.length) : null;
  const [picture, setPicture] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    waiting.push(async () => {
      if (cancelled) return;
      const found = await invoke<string | null>("get_library_cover", { id }).catch(() => null);
      if (!cancelled) setPicture(found);
    });
    next();
    return () => {
      cancelled = true;
    };
  }, [id]);
  return id ? picture : cover;
}
