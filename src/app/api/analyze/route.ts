import { NextResponse } from "next/server";
import type { AnalyzeResponse } from "@/lib/types";
import { analyzeCompany } from "@/lib/analyze";
import { cacheKey, getOrSet } from "@/lib/cache";
import { errorMessage, NotValuableError } from "@/lib/errors";
import { fetchFinancialData } from "@/lib/providers/resolve";

export const dynamic = "force-dynamic";
/** Data fetch plus two time-boxed AI calls (25 s and 30 s). */
export const maxDuration = 60;

/** Long enough that repeat searches are free, short enough that prices stay current. */
const CACHE_TTL_MS = 10 * 60 * 1000;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { ticker?: unknown } | null;
  const ticker = typeof body?.ticker === "string" ? body.ticker.trim() : "";
  if (!ticker || ticker.length > 20) {
    return NextResponse.json({ error: "Ange en giltig ticker, t.ex. AAPL eller VOLV-B.ST." }, { status: 400 });
  }

  try {
    const result = await getOrSet(cacheKey("analyze", ticker), CACHE_TTL_MS, async () =>
      analyzeCompany(await fetchFinancialData(ticker)),
    );
    const response: AnalyzeResponse = { ...result.value, cachedAt: result.fresh ? undefined : result.computedAt };
    return NextResponse.json(response);
  } catch (err) {
    const status = err instanceof NotValuableError ? 404 : 502;
    return NextResponse.json({ error: errorMessage(err, "Okänt fel vid datahämtning.") }, { status });
  }
}
