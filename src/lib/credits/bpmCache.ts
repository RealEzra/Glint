import { normalizeText } from "@/lib/local/libraryIndex";

const STORAGE_KEY = "glint_bpm_cache_v1";
const MAX_ENTRIES = 2000;

export interface CachedBpm {
  bpm?: number;
  key?: string;
  url?: string;
  updatedAt: number;
}

let memory: Record<string, CachedBpm> | null = null;

function cleanPart(text: string): string {
  return normalizeText(text).replace(/\s+/g, " ").trim();
}

export function bpmCacheKey(title: string, artist: string): string {
  return `${cleanPart(title)}::${cleanPart(artist)}`;
}

function readStorage(): Record<string, CachedBpm> {
  if (memory) return memory;
  const fresh: Record<string, CachedBpm> = {};
  try {
    if (typeof localStorage === "undefined") {
      memory = fresh;
      return memory;
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      memory = fresh;
      return memory;
    }
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (!v || typeof v !== "object" || Array.isArray(v)) continue;
        const entry = v as Record<string, unknown>;
        const bpm = typeof entry.bpm === "number" && Number.isFinite(entry.bpm) && entry.bpm > 0 ? Math.round(entry.bpm) : undefined;
        const key = typeof entry.key === "string" && entry.key.trim() ? entry.key.trim() : undefined;
        const url = typeof entry.url === "string" && entry.url.trim() ? entry.url.trim() : undefined;
        const updatedAt = typeof entry.updatedAt === "number" && Number.isFinite(entry.updatedAt) ? entry.updatedAt : 0;
        if (bpm || key) {
          // Older ones were saved with curly quotes
          fresh[normalizeText(k)] = { ...(bpm ? { bpm } : {}), ...(key ? { key } : {}), ...(url ? { url } : {}), updatedAt };
        }
      }
    }
  } catch {
    // Ignore unreadable or unavailable storage
  }
  memory = fresh;
  return memory;
}

function writeStorage(store: Record<string, CachedBpm>): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore quota or unavailable storage errors
  }
}

function trimStore(store: Record<string, CachedBpm>): Record<string, CachedBpm> {
  const entries = Object.entries(store);
  if (entries.length <= MAX_ENTRIES) return store;
  entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  const trimmed: Record<string, CachedBpm> = {};
  for (let i = 0; i < MAX_ENTRIES; i++) {
    const [k, v] = entries[i];
    trimmed[k] = v;
  }
  return trimmed;
}

export function getCachedBpm(title: string, artist: string): CachedBpm | null {
  if (!title.trim()) return null;
  const store = readStorage();
  return store[bpmCacheKey(title, artist)] ?? null;
}

export function setCachedBpm(
  title: string,
  artist: string,
  data: { bpm?: number | null; key?: string | null; url?: string | null }
): void {
  if (!title.trim()) return;
  const bpm = typeof data.bpm === "number" && Number.isFinite(data.bpm) && data.bpm > 0 ? Math.round(data.bpm) : undefined;
  const key = typeof data.key === "string" && data.key.trim() ? data.key.trim() : undefined;
  const url = typeof data.url === "string" && data.url.trim() ? data.url.trim() : undefined;
  if (!bpm && !key) return;

  const store = readStorage();
  const cacheKey = bpmCacheKey(title, artist);
  const existing = store[cacheKey];
  store[cacheKey] = {
    ...(bpm ? { bpm } : existing?.bpm ? { bpm: existing.bpm } : {}),
    ...(key ? { key } : existing?.key ? { key: existing.key } : {}),
    ...(url ? { url } : existing?.url ? { url: existing.url } : {}),
    updatedAt: Date.now(),
  };

  memory = trimStore(store);
  writeStorage(memory);
}

export function getAllCachedBpm(): Record<string, CachedBpm> {
  return { ...readStorage() };
}
