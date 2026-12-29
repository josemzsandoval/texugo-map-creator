/** Decoded blocks, shared between tiles and kept up to a memory limit. */
const MAX_CACHE_BYTES = 256 * 1024 * 1024;

interface Entry {
  data: Promise<{ bytes: number }>;
  bytes: number;
}

const cache = new Map<string, Entry>();
let cachedBytes = 0;
let nextId = 0;

/** A prefix for the keys of one dataset. */
export const newCacheId = (): number => nextId++;

function evict(): void {
  for (const [key, e] of cache) {
    if (cachedBytes <= MAX_CACHE_BYTES) return;
    if (!e.bytes) continue; // still loading
    cache.delete(key);
    cachedBytes -= e.bytes;
  }
}

/** The block with this key, read with `load` when it is not at hand. */
export function cached<T extends { bytes: number }>(
  key: string,
  load: () => Promise<T>,
): Promise<T> {
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key); // most recently used goes last
    cache.set(key, hit);
    return hit.data as Promise<T>;
  }
  // Never cancelled with the tile that asked first: other tiles share it.
  const loading = load();
  const entry: Entry = { data: loading, bytes: 0 };
  cache.set(key, entry);
  loading.then(
    (c) => {
      entry.bytes = Math.max(1, c.bytes);
      cachedBytes += entry.bytes;
      evict();
    },
    () => cache.delete(key),
  );
  return loading;
}
