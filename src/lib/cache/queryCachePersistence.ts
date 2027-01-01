import type { QueryClient, QueryKey } from "@tanstack/react-query";

const DB_NAME = "glint_companion_cache";
const DB_VERSION = 1;
const STORE_NAME = "queries";
const DAY_MS = 1000 * 60 * 60 * 24;
const MAX_AGE_MS = 14 * DAY_MS;
/** Someone may add the lyrics tomorrow, so a song without any is only remembered for a day. */
const MAX_MISS_AGE_MS = DAY_MS;
/** Raised when Glint gets better at finding songs, so what it missed before is looked up again. */
const MATCHING = 2;

interface CachedEntry {
  keyHash: string;
  queryKey: QueryKey;
  data: unknown;
  updatedAt: number;
  /** Left out by older versions. */
  matching?: number;
}

/** Whether a saved answer still counts. */
export function isFresh(entry: Pick<CachedEntry, "queryKey" | "data" | "updatedAt" | "matching">, now: number): boolean {
  if (!entry.queryKey || entry.data === undefined) return false;
  if (entry.data === null && entry.matching !== MATCHING) return false;
  return now - entry.updatedAt <= (entry.data === null ? MAX_MISS_AGE_MS : MAX_AGE_MS);
}

function openCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "keyHash" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function putEntry(entry: CachedEntry): Promise<void> {
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

/** Set while saved answers are put back, so they aren't saved again. */
let restoring = false;

/** Puts back what was saved, and deletes what's too old to use. */
export async function hydrateQueryCache(queryClient: QueryClient): Promise<number> {
  try {
    const db = await openCacheDb();
    const entries = await new Promise<CachedEntry[]>((resolve, reject) => {
      const store = db.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const now = Date.now();
        const saved = (req.result as CachedEntry[]) ?? [];
        // In the same transaction, so nothing that another window just saved gets lost
        for (const entry of saved) if (!isFresh(entry, now)) store.delete(entry.keyHash);
        resolve(saved.filter((entry) => isFresh(entry, now)));
      };
      req.onerror = () => reject(req.error);
    });
    db.close();

    restoring = true;
    for (const entry of entries) queryClient.setQueryData(entry.queryKey, entry.data, { updatedAt: entry.updatedAt });
    return entries.length;
  } catch {
    return 0;
  } finally {
    restoring = false;
  }
}

/** Only what comes from the internet. What comes from music files can change with them. */
export function isWorthKeeping([kind]: QueryKey, data: unknown): boolean {
  if (data === undefined) return false;
  // Someone may add the credits soon, so only the ones that are there are kept
  if (kind === "credits") return Boolean((data as { credits?: unknown[] } | null)?.credits?.length);
  return kind === "lyrics" || kind === "translated-lyrics";
}

export function attachQueryCachePersistence(queryClient: QueryClient): () => void {
  return queryClient.getQueryCache().subscribe((event) => {
    // Only new answers, not each time one is asked for
    if (restoring || event.type !== "updated" || event.action.type !== "success") return;
    const query = event.query;
    if (query.state.status !== "success" || !isWorthKeeping(query.queryKey, query.state.data)) return;
    void putEntry({
      keyHash: query.queryHash,
      queryKey: query.queryKey,
      data: query.state.data,
      updatedAt: query.state.dataUpdatedAt || Date.now(),
      matching: MATCHING,
    });
  });
}

export async function getPersistedCacheCount(): Promise<number> {
  try {
    const db = await openCacheDb();
    const count = await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return count;
  } catch {
    return 0;
  }
}

export async function clearPersistedCache(): Promise<void> {
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}
