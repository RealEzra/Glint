import type { QueryClient, QueryKey } from "@tanstack/react-query";

const DB_NAME = "glint_companion_cache";
const DB_VERSION = 1;
const STORE_NAME = "queries";
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 14; // 14 days

interface CachedEntry {
  keyHash: string;
  queryKey: QueryKey;
  data: unknown;
  updatedAt: number;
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

export async function hydrateQueryCache(queryClient: QueryClient): Promise<number> {
  try {
    const db = await openCacheDb();
    const entries = await new Promise<CachedEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as CachedEntry[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();

    const now = Date.now();
    let restored = 0;
    for (const entry of entries) {
      if (!entry.queryKey || entry.data === undefined) continue;
      if (now - entry.updatedAt > MAX_AGE_MS) continue;
      queryClient.setQueryData(entry.queryKey, entry.data, { updatedAt: entry.updatedAt });
      restored++;
    }
    return restored;
  } catch {
    return 0;
  }
}

export function attachQueryCachePersistence(queryClient: QueryClient): () => void {
  return queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated") return;
    const query = event.query;
    // Only lyrics from the internet are worth keeping. What comes from music files can change with them.
    if (query.queryKey[0] !== "lyrics") return;
    if (query.state.status !== "success" || query.state.data === undefined) return;
    void putEntry({
      keyHash: query.queryHash,
      queryKey: query.queryKey,
      data: query.state.data,
      updatedAt: query.state.dataUpdatedAt || Date.now(),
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
