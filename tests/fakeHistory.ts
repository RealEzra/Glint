/** A stand-in for the browser's database, with the two parts that the listening history uses. */
type Entries = Map<IDBValidKey, unknown>;

export function fakeHistory() {
  const stores: Record<string, Entries> = { plays: new Map(), covers: new Map() };
  const request = <T>(result: T) => {
    const req = { result, onsuccess: null as (() => void) | null };
    setTimeout(() => req.onsuccess?.());
    return req;
  };
  const read = (name: string, above: number | string | null, most: number) => {
    const found = [...stores[name]].sort(([a], [b]) => (a < b ? -1 : 1));
    return (above === null ? found : found.filter(([key]) => key > above)).slice(0, most);
  };
  const database = {
    transaction: () => {
      const tx = {
        oncomplete: null as (() => void) | null,
        objectStore: (name: string) => ({
          getAll: (above: string | null, most: number) => request(read(name, above, most).map(([, value]) => value)),
          getAllKeys: (above: string | null, most: number) => request(read(name, above, most).map(([key]) => key)),
          put: (value: { playedAt?: number }, key?: string) => void stores[name].set(key ?? value.playedAt!, structuredClone(value)),
          delete: (key: IDBValidKey) => void stores[name].delete(key),
          clear: () => stores[name].clear(),
        }),
      };
      setTimeout(() => tx.oncomplete?.());
      return tx;
    },
  };
  return { stores, globals: { indexedDB: { open: () => request(database) }, IDBKeyRange: { lowerBound: (key: unknown) => key } } };
}
