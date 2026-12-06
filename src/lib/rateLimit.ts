// Per-client request limits, so a public deployment can't be used to burn
// through the API quotas. Like the cache it lives in one server process; a
// deployment with many instances would need a shared store.

const windows = new Map<string, number[]>();
const MAX_TRACKED_CLIENTS = 10_000;

/** True if `key` may make another request: at most `limit` per `windowMs`. */
export function allowRequest(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  if (windows.size > MAX_TRACKED_CLIENTS) {
    for (const [k, times] of windows) if (now - times[times.length - 1] > windowMs) windows.delete(k);
  }
  const recent = (windows.get(key) ?? []).filter((time) => now - time < windowMs);
  if (recent.length >= limit) {
    windows.set(key, recent);
    return false;
  }
  recent.push(now);
  windows.set(key, recent);
  return true;
}

/** The client's IP as reported by the hosting proxy, or a shared bucket when unknown. */
export function clientId(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip") || "local";
}
