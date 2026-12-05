// Google Gemini over its REST API. Plain fetch keeps the dependency surface
// small; the only endpoint used is `generateContent`.

export const GEMINI_MODEL = "gemini-3.6-flash";

const BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

/** Overload and rate-limit responses are usually transient and are retried while time remains. */
const RETRYABLE = new Set([429, 500, 503]);
const RETRY_DELAYS_MS = [1000, 3000];

function apiKey(): string {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY saknas i miljövariablerna.");
  return key;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * One `generateContent` call, retries included, bounded by `timeoutMs`, so
 * a slow or overloaded API delays an analysis by at most that long.
 */
export async function generateContent<T>(body: unknown, timeoutMs: number): Promise<T> {
  const deadline = Date.now() + timeoutMs;

  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${BASE_URL}/models/${GEMINI_MODEL}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey() },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Math.max(deadline - Date.now(), 1)),
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "TimeoutError") {
        throw new Error(`Gemini svarade inte inom ${Math.round(timeoutMs / 1000)} sekunder.`);
      }
      throw err;
    }
    if (res.ok) return (await res.json()) as T;

    const delay = RETRY_DELAYS_MS[attempt];
    if (RETRYABLE.has(res.status) && delay != null && Date.now() + delay < deadline) {
      await sleep(delay);
      continue;
    }
    throw new Error(`Gemini svarade ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}
