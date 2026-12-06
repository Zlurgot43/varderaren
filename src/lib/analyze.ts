// The analysis pipeline shared by both API routes. It runs in three steps
// and streams each result as soon as it is ready: the company data with its
// market assumptions, then the peer companies, then the written analysis.
// The page can show the valuation after the first step, because it computes
// the valuation itself. Only the company data is required; peers and the
// text degrade gracefully.

import type { AnalysisEvent, CompanyAnalysis, FinancialData, PeerCompany } from "@/lib/types";
import { generateAnalysis } from "@/lib/ai/analysis";
import { identifyPeers } from "@/lib/ai/peers";
import { cacheKey, getOrSet } from "@/lib/cache";
import { errorMessage } from "@/lib/errors";
import { resolvePeers } from "@/lib/providers/peers";
import { getAssumptions } from "@/lib/providers/rates";
import { fetchFinancialData } from "@/lib/providers/resolve";
import { runValuation } from "@/lib/valuation/consensus";

/** Prices and everything derived from them. */
const PRICE_TTL_MS = 10 * 60 * 1000;
/** Which companies are comparable changes slowly; keeping the AI's choice makes repeat runs agree. */
const PEER_CHOICE_TTL_MS = 24 * 60 * 60 * 1000;
const SHOW_CACHE_AGE_AFTER_MS = 60 * 1000;

/** Caches under `key` when there is one (a ticker); uploads are computed every time. */
async function cached<T>(key: string | undefined, ttlMs: number, compute: () => Promise<T>): Promise<T> {
  return key ? (await getOrSet(key, ttlMs, compute)).value : compute();
}

export async function loadCompany(ticker: string): Promise<CompanyAnalysis> {
  const result = await getOrSet(cacheKey("company", ticker), PRICE_TTL_MS, async () => {
    const data = await fetchFinancialData(ticker);
    return { data, assumptions: await getAssumptions(data.market) };
  });
  // Only worth mentioning once the data is noticeably old (a joined in-flight request is brand new).
  const age = Date.now() - result.computedAt;
  return { ...result.value, cachedAt: age > SHOW_CACHE_AGE_AFTER_MS ? result.computedAt : undefined };
}

async function findPeers(data: FinancialData, ticker?: string): Promise<{ peers: PeerCompany[]; note?: string }> {
  try {
    const candidates = await cached(ticker && cacheKey("peer-choice", ticker), PEER_CHOICE_TTL_MS, () => identifyPeers(data));
    const peers = await cached(ticker && cacheKey("peers", ticker), PRICE_TTL_MS, () => resolvePeers(candidates));
    return { peers };
  } catch (err) {
    return { peers: [], note: `Jämförelsebolag kunde inte tas fram (${errorMessage(err)}).` };
  }
}

/** `ticker` enables caching; leave it out for uploaded reports. */
export async function* analysisEvents(company: CompanyAnalysis, ticker?: string): AsyncGenerator<AnalysisEvent> {
  yield { type: "company", ...company };

  const { peers, note } = await findPeers(company.data, ticker);
  yield { type: "peers", peers, note };

  try {
    const valuation = runValuation(company.data, peers, company.assumptions);
    // A text written without peers isn't cached: the next run may get them and value differently.
    const key = ticker && !note ? cacheKey("analysis", ticker) : undefined;
    const analysis = await cached(key, PRICE_TTL_MS, () => generateAnalysis(company.data, valuation, company.assumptions));
    yield { type: "analysis", analysis };
  } catch (err) {
    yield { type: "analysisError", error: errorMessage(err) };
  }
}
