import { analysisEvents, loadCompany } from "@/lib/analyze";
import { DEMO_TICKERS, demoEvents, findSnapshot, isDemoMode } from "@/lib/demo";
import { failure, jsonError, ndjson, rateLimited } from "@/lib/http";

export const dynamic = "force-dynamic";
/** Data fetch plus two time-boxed AI calls (40 s and 45 s); the valuation streams out before either. */
export const maxDuration = 120;

/**
 * POST { ticker } → a stream of AnalysisEvents (newline-delimited JSON), or
 * a JSON error before the stream starts when the company can't be found.
 */
export async function POST(request: Request) {
  const limited = rateLimited(request, "analyze", 60, 60 * 60 * 1000);
  if (limited) return limited;

  const body = (await request.json().catch(() => null)) as { ticker?: unknown } | null;
  const ticker = typeof body?.ticker === "string" ? body.ticker.trim() : "";
  if (!ticker || ticker.length > 20) return jsonError("Ange en giltig ticker, t.ex. AAPL eller VOLV-B.ST.", 400);

  if (isDemoMode()) {
    const snapshot = findSnapshot(ticker);
    if (!snapshot) {
      return jsonError(
        `Demoläget innehåller ${DEMO_TICKERS.join(", ")}. Lägg till API-nycklar för att värdera andra bolag (se README).`,
        404,
      );
    }
    return ndjson(demoEvents(snapshot));
  }

  try {
    return ndjson(analysisEvents(await loadCompany(ticker), ticker));
  } catch (err) {
    return failure(err, "Okänt fel vid datahämtning.");
  }
}
