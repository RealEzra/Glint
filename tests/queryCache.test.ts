import { QueryClient } from "@tanstack/react-query";
import { expect, test } from "bun:test";
import { attachQueryCachePersistence, hydrateQueryCache, isFresh, isWorthKeeping } from "../src/lib/cache/queryCachePersistence";

const HOUR = 60 * 60 * 1000;
const now = 1000 * HOUR;
const entry = (data: unknown, hoursAgo: number, matching?: number) => ({ queryKey: ["lyrics", "1"], data, updatedAt: now - hoursAgo * HOUR, matching });

test("found lyrics are kept for two weeks, also from older versions", () => {
  expect(isFresh(entry({ id: 1 }, 13 * 24), now)).toBe(true);
  expect(isFresh(entry({ id: 1 }, 13 * 24, 2), now)).toBe(true);
  expect(isFresh(entry({ id: 1 }, 15 * 24, 2), now)).toBe(false);
});

test("missing lyrics are looked for again after a day, or once Glint got better at it", () => {
  expect(isFresh(entry(null, 23, 2), now)).toBe(true);
  expect(isFresh(entry(null, 25, 2), now)).toBe(false);
  expect(isFresh(entry(null, 1), now)).toBe(false);
  expect(isFresh(entry(undefined, 1, 2), now)).toBe(false);
});

test("keeps lyrics and found credits, but nothing from music files", () => {
  expect(isWorthKeeping(["lyrics", "1"], null)).toBe(true);
  expect(isWorthKeeping(["credits", {}], { groups: [{ title: "Produced by", people: [{ name: "Ada", roles: [] }] }] })).toBe(true);
  expect(isWorthKeeping(["credits", {}], { groups: [] })).toBe(false);
  expect(isWorthKeeping(["credits", {}], null)).toBe(false);
  expect(isWorthKeeping(["local-lyrics", "a"], { id: 1 })).toBe(false);
});

/** Just enough of IndexedDB for one store. Counts what's written. */
function fakeDb(entries: { keyHash: string }[]) {
  const saved = new Map(entries.map((e) => [e.keyHash, e]));
  const writes: string[] = [];
  const answer = (result?: unknown) => {
    const req = { result, onsuccess: null as null | (() => void) };
    queueMicrotask(() => req.onsuccess?.());
    return req;
  };
  const store = {
    getAll: () => answer([...saved.values()]),
    put: (entry: { keyHash: string }) => (writes.push(entry.keyHash), saved.set(entry.keyHash, entry), answer()),
    delete: (key: string) => (saved.delete(key), answer()),
  };
  const transaction = () => {
    const tx = { objectStore: () => store, oncomplete: null as null | (() => void) };
    setTimeout(() => tx.oncomplete?.(), 0);
    return tx;
  };
  return { saved, writes, indexedDB: { open: () => answer({ transaction, close() {} }) } };
}

test("starting deletes what's too old, keeps the rest, and only saves new answers", async () => {
  const DAY = 24 * HOUR;
  const saved = (id: string, data: unknown, daysAgo: number, matching?: number) => ({
    keyHash: JSON.stringify(["lyrics", id]), queryKey: ["lyrics", id], data, updatedAt: Date.now() - daysAgo * DAY, matching,
  });
  const db = fakeDb([saved("old version", { id: 1 }, 13), saved("new", { id: 2 }, 1, 2), saved("too old", { id: 3 }, 15, 2), saved("missed", null, 2, 2)]);
  const before = globalThis.indexedDB;
  globalThis.indexedDB = db.indexedDB as unknown as IDBFactory;
  const client = new QueryClient();
  const stop = attachQueryCachePersistence(client);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 10));
  try {
    expect(await hydrateQueryCache(client)).toBe(2);
    await settle();
    expect(client.getQueryData<{ id: number }>(["lyrics", "old version"])).toEqual({ id: 1 });
    expect([...db.saved.values()].map((e) => (e as unknown as { queryKey: string[] }).queryKey[1])).toEqual(["old version", "new"]);
    expect(db.writes).toEqual([]);

    await client.fetchQuery({ queryKey: ["lyrics", "played now"], queryFn: () => ({ id: 4 }) });
    await settle();
    expect(db.writes).toEqual([JSON.stringify(["lyrics", "played now"])]);
    // Looked up again: saved once, not also when the lookup starts
    await client.fetchQuery({ queryKey: ["lyrics", "new"], queryFn: () => ({ id: 5 }) });
    await settle();
    expect(db.writes.slice(1)).toEqual([JSON.stringify(["lyrics", "new"])]);
  } finally {
    stop();
    client.clear();
    globalThis.indexedDB = before;
  }
});
