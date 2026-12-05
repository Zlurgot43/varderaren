// In-memory TTL cache with request de-duplication. Repeat searches within
// the TTL cost no API calls, and concurrent requests for the same key share
// one computation. It lives in a single server process; running several
// instances would call for a shared store such as Redis behind the same
// `getOrSet` signature.

interface Entry {
  value: unknown;
  storedAt: number;
  expiresAt: number;
}

const store = new Map<string, Entry>();
const inFlight = new Map<string, Promise<unknown>>();

export interface Cached<T> {
  value: T;
  /** False when served from the cache or joined to a computation already in flight. */
  fresh: boolean;
  /** When the value was computed (epoch ms). */
  computedAt: number;
}

/** Returns the cached value for `key`, or computes and caches it. Failures are never cached. */
export async function getOrSet<T>(key: string, ttlMs: number, compute: () => Promise<T>): Promise<Cached<T>> {
  const hit = store.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return { value: hit.value as T, fresh: false, computedAt: hit.storedAt };
  }

  const pending = inFlight.get(key) as Promise<T> | undefined;
  if (pending) return { value: await pending, fresh: false, computedAt: Date.now() };

  const promise = compute();
  inFlight.set(key, promise);
  try {
    const value = await promise;
    const now = Date.now();
    store.set(key, { value, storedAt: now, expiresAt: now + ttlMs });
    return { value, fresh: true, computedAt: now };
  } finally {
    inFlight.delete(key);
  }
}

/** Case- and whitespace-insensitive cache key. */
export function cacheKey(...parts: string[]): string {
  return parts.map((part) => part.trim().toUpperCase()).join(":");
}
