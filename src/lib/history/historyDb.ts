import type { ListeningRecord } from "@/lib/history/types";

const DB_NAME = "glint_history";
const PLAYS = "plays";
/** One small cover for each song, so repeated plays don't store it again. */
const COVERS = "covers";
const THUMB_PX = 96;
/** Where plays were kept before 0.4. */
const OLD_KEY = "glint_companion_stats_v1";

type StoredPlay = Omit<ListeningRecord, "albumArt">;

let opening: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(PLAYS, { keyPath: "playedAt" });
      req.result.createObjectStore(COVERS);
    };
    req.onsuccess = () => {
      req.result.onclose = () => (opening = null);
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  }).catch((e) => {
    opening = null;
    throw e;
  });
  return opening;
}

function finished(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

function result<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function withoutCover({ albumArt: _, ...play }: ListeningRecord): StoredPlay {
  return play;
}

/** Players hand over covers as full-size data URLs. Web addresses are already short. */
function thumbnail(src: string): Promise<string | null> {
  if (!src.startsWith("data:")) return Promise.resolve(src);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, THUMB_PX / Math.max(img.width, img.height, 1));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(null);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Writing years of plays at once would hold up the app. */
const AT_ONCE = 2000;

async function put(plays: ListeningRecord[], progress?: (saved: number) => void): Promise<void> {
  const covers = new Map<string, string>();
  for (const { trackId, albumArt } of plays) {
    if (!albumArt || covers.has(trackId)) continue;
    const small = await thumbnail(albumArt);
    if (small) covers.set(trackId, small);
  }
  const db = await openDb();
  for (let i = 0; i === 0 || i < plays.length; i += AT_ONCE) {
    const tx = db.transaction([PLAYS, COVERS], "readwrite");
    for (const play of plays.slice(i, i + AT_ONCE)) tx.objectStore(PLAYS).put(withoutCover(play));
    if (i === 0) for (const [id, cover] of covers) tx.objectStore(COVERS).put(cover, id);
    await finished(tx);
    progress?.(Math.min(plays.length, i + AT_ONCE));
  }
}

/** Moves plays out of localStorage. They're only removed there once they're safely stored. */
async function importOld(): Promise<void> {
  const raw = localStorage.getItem(OLD_KEY);
  if (!raw) return;
  let old: unknown;
  try {
    old = JSON.parse(raw);
  } catch {
    old = [];
  }
  const plays = (Array.isArray(old) ? (old as ListeningRecord[]) : []).filter(
    (p) => typeof p?.playedAt === "number" && typeof p.trackId === "string"
  );
  await put(plays);
  localStorage.removeItem(OLD_KEY);
}

/** Everything in a store, `size` entries at a time. */
async function readAll<T>(store: IDBObjectStore, size: number): Promise<[IDBValidKey[], T[]]> {
  const keys: IDBValidKey[] = [];
  const values: T[] = [];
  for (let range: IDBKeyRange | null = null; ; range = IDBKeyRange.lowerBound(keys[keys.length - 1], true)) {
    const [someKeys, some] = await Promise.all([result(store.getAllKeys(range, size)), result(store.getAll(range, size) as IDBRequest<T[]>)]);
    for (const key of someKeys) keys.push(key);
    for (const value of some) values.push(value);
    if (some.length < size) return [keys, values];
  }
}

/** Every saved play, oldest first. `gently` takes a little longer but never holds up the app. */
export async function loadHistory(gently = false): Promise<ListeningRecord[]> {
  await importOld();
  const tx = (await openDb()).transaction([PLAYS, COVERS], "readonly");
  const most = 0xffffffff;
  const [[, plays], [ids, images]] = await Promise.all([
    readAll<StoredPlay>(tx.objectStore(PLAYS), gently ? 1000 : most),
    readAll<string>(tx.objectStore(COVERS), gently ? 200 : most),
  ]);
  const byTrack = new Map(ids.map((id, i) => [id, images[i]]));
  return plays.map((p) => ({ ...p, albumArt: byTrack.get(p.trackId) }));
}

/** Adds a play, or updates the one that began at the same moment. */
export const savePlay = (play: ListeningRecord) => put([play]);

/** Adds plays from a backup, leaving out ones that are already here. Returns the whole history. */
export async function addPlays(plays: ListeningRecord[]): Promise<ListeningRecord[]> {
  const known = new Set((await loadHistory()).map((p) => p.playedAt));
  await put(plays.filter((p) => !known.has(p.playedAt)));
  return loadHistory();
}

/** Adds many new plays and tells how many are saved. When they don't all fit, none stay. */
export async function saveImport(plays: ListeningRecord[], progress: (saved: number) => void): Promise<void> {
  try {
    await put(plays, progress);
  } catch (e) {
    await deletePlays(plays.map((p) => p.playedAt)).catch(() => {});
    throw e;
  }
}

export async function deletePlays(playedAt: number[]): Promise<void> {
  const db = await openDb();
  for (let i = 0; i < playedAt.length; i += AT_ONCE) {
    const tx = db.transaction(PLAYS, "readwrite");
    for (const key of playedAt.slice(i, i + AT_ONCE)) tx.objectStore(PLAYS).delete(key);
    await finished(tx);
  }
}

export async function clearHistory(): Promise<void> {
  const tx = (await openDb()).transaction([PLAYS, COVERS], "readwrite");
  tx.objectStore(PLAYS).clear();
  tx.objectStore(COVERS).clear();
  await finished(tx);
  localStorage.removeItem(OLD_KEY);
}
