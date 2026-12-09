// Avanza: data for Swedish stocks, and the fallback for US stocks outside
// Financial Modeling Prep's free plan.
//
// No free official API covers Nasdaq Stockholm fundamentals, so this uses
// the public, unauthenticated JSON endpoints behind avanza.se's own stock
// pages. They are undocumented and may change; failures surface as errors
// rather than silently missing data.
//
// The key figures are a current snapshot, plus yearly revenue, profit and
// EPS from the stock page's analysis tab. There is no EBITDA or debt/cash
// split without logging in, so the models that need those inputs are
// excluded instead of being fed guesses.

import { z, type ZodType } from "zod";
import type { FinancialData, Market, YearlyFinancials } from "@/lib/types";
import { NotValuableError } from "@/lib/errors";
import { computeCagr } from "@/lib/valuation/cagr";

const BASE = "https://www.avanza.se/_api";
const HEADERS = {
  "Content-Type": "application/json",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
};

// Schemas for the parts of Avanza's responses the app reads. Parsing with
// them turns a silent format change into a clear error, and the contract
// tests and the daily upstream check run the same schemas.

const SearchHitSchema = z.object({
  type: z.string(),
  /** e.g. "Volvo B (VOLV B)", or just "SEB A" when the name is the symbol */
  title: z.string(),
  orderBookId: z.string(),
  flagCode: z.string(),
  marketPlaceName: z.string().optional(),
  price: z.object({ last: z.string().optional(), currency: z.string().optional() }).optional(),
});
type SearchHit = z.infer<typeof SearchHitSchema>;

export const SearchResponseSchema = z.object({ hits: z.array(SearchHitSchema).default([]) });

const Amount = z.object({ value: z.number() }).optional();

export const StockGuideSchema = z.object({
  name: z.string(),
  /** Most specific first, e.g. [Telekomutrustning, Telekommunikation, Teknologi]. */
  sectors: z.array(z.object({ sectorName: z.string() })).optional(),
  listing: z.object({ currency: z.string() }),
  keyIndicators: z.object({
    beta: z.number().optional(),
    returnOnEquity: z.number().optional(),
    netMargin: z.number().optional(),
    directYield: z.number().optional(),
    marketCapital: Amount,
    equityPerShare: Amount,
    turnoverPerShare: Amount,
    earningsPerShare: Amount,
  }),
  quote: z.object({ last: z.number(), changePercent: z.number() }),
});

/** A yearly series: one point per fiscal year, value null when not reported. */
const YearlySeries = z
  .array(z.object({ financialYear: z.number(), value: z.number().nullish() }))
  .optional();

/** Multi-year history from the "analysis" tab of Avanza's stock pages. */
export const StockAnalysisSchema = z.object({
  companyFinancialsByYear: z.object({ sales: YearlySeries, netProfit: YearlySeries }).partial().optional(),
  companyKeyRatiosByYear: z.object({ earningsPerShare: YearlySeries }).partial().optional(),
});

export const StockDetailsSchema = z.object({
  stock: z.object({ numberOfShares: z.number().optional() }).optional(),
  company: z.object({ totalNumberOfShares: z.number().optional(), description: z.string().optional() }).optional(),
});

export interface StockMatch {
  name: string;
  /** In the app's own format: "VOLV-B.ST" for Stockholm, "AAPL" for the US. */
  ticker: string;
  market: Market;
  exchange?: string;
  currency?: string;
}

async function avanzaJson<T>(path: string, schema: ZodType<T>, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { headers: HEADERS, cache: "no-store", ...init });
  if (!res.ok) throw new Error(`Avanza ${path} misslyckades (${res.status}).`);
  const parsed = schema.safeParse(await res.json());
  if (!parsed.success) throw new Error(`Avanza har ändrat formatet på ${path}: ${parsed.error.issues[0]?.message ?? "okänt fel"}.`);
  return parsed.data;
}

/** "VOLV-B.ST" → "VOLV B", the form Avanza's search and titles use. */
function toAvanzaSymbol(ticker: string): string {
  return ticker.trim().replace(/\.ST$/i, "").replace(/-/g, " ").toUpperCase();
}

/**
 * Finds the stock whose title ends in exactly "(SYMBOL)" on the requested
 * market: the search is fuzzy, and the same symbol can exist on several
 * exchanges ("HPQ" is also a Canadian company). For Swedish tickers the
 * best fuzzy hit is accepted as a last resort; the UI shows its name, so a
 * near miss is visible.
 */
async function searchHits(query: string): Promise<SearchHit[]> {
  const { hits } = await avanzaJson("/search/filtered-search", SearchResponseSchema, {
    method: "POST",
    body: JSON.stringify({ query, searchFilter: { types: ["STOCK"] } }),
  });
  return hits.filter((hit) => hit.type === "STOCK");
}

/** "Volvo B (VOLV B)" → { name: "Volvo B", symbol: "VOLV B" }; "SEB A" → both "SEB A". */
function parseTitle(title: string): { name: string; symbol: string } {
  const match = title.match(/^(.*)\(([^)]+)\)\s*$/);
  return match ? { name: match[1].trim(), symbol: match[2].trim() } : { name: title, symbol: title };
}

/** Stocks matching a name or ticker, limited to the exchanges the app can value (Stockholm and the US). */
export async function searchStocks(query: string): Promise<StockMatch[]> {
  const hits = await searchHits(query);
  return hits
    .filter((hit): hit is SearchHit & { flagCode: Market } => hit.flagCode === "SE" || hit.flagCode === "US")
    .map((hit) => {
      const { name, symbol } = parseTitle(hit.title);
      const base = symbol.toUpperCase().replace(/\s+/g, "-");
      return {
        name,
        ticker: hit.flagCode === "SE" ? `${base}.ST` : base,
        market: hit.flagCode,
        exchange: hit.marketPlaceName,
        currency: hit.price?.currency,
      };
    });
}

async function findOrderBookId(ticker: string, market: Market): Promise<string> {
  const symbol = toAvanzaSymbol(ticker);
  const onMarket = (await searchHits(symbol)).filter((hit) => hit.flagCode === market);
  const hit =
    onMarket.find((h) => parseTitle(h.title).symbol.toUpperCase() === symbol) ?? (market === "SE" ? onMarket[0] : undefined);
  if (!hit) throw new NotValuableError(`Hittade ingen aktie med tickern ${ticker.trim().toUpperCase()} hos Avanza.`);
  return hit.orderBookId;
}

export async function fetchAvanzaData(ticker: string, market: Market = "SE"): Promise<FinancialData> {
  const id = await findOrderBookId(ticker, market);
  const [guide, details, analysis] = await Promise.all([
    avanzaJson(`/market-guide/stock/${id}`, StockGuideSchema),
    avanzaJson(`/market-guide/stock/${id}/details`, StockDetailsSchema).catch(() => null),
    avanzaJson(`/market-guide/stock/${id}/analysis`, StockAnalysisSchema).catch(() => null),
  ]);
  const history = yearlyHistory(analysis);
  const revenueCagr = computeCagr(history.map((year) => year.revenue));

  const ki = guide.keyIndicators;
  const price = guide.quote.last;
  const eps = ki.earningsPerShare?.value;
  const sectors = guide.sectors?.map((s) => s.sectorName) ?? [];

  // Avanza reports the dividend yield, not the payout ratio: annual dividend
  // = price × yield, payout = dividend / EPS.
  const payoutRatio =
    ki.directYield != null && eps != null && eps > 0 && price > 0
      ? Math.min(Math.max((price * ki.directYield) / eps, 0), 1)
      : undefined;

  return {
    ticker: ticker.trim().toUpperCase(),
    companyName: guide.name,
    market,
    currency: guide.listing.currency || (market === "SE" ? "SEK" : "USD"),
    sector: sectors.at(-1),
    industry: sectors.length > 1 ? sectors[0] : undefined,
    description: details?.company?.description || undefined,

    price,
    hasMarketPrice: true,
    priceChangePct: guide.quote.changePercent,
    marketCap: ki.marketCapital?.value,
    sharesOutstanding: details?.company?.totalNumberOfShares ?? details?.stock?.numberOfShares,
    beta: ki.beta,

    epsTtm: eps,
    revenuePerShare: ki.turnoverPerShare?.value,
    bookValuePerShare: ki.equityPerShare?.value,

    roe: ki.returnOnEquity,
    netMargin: ki.netMargin,
    payoutRatio,

    revenueGrowth: revenueCagr ?? undefined,
    growthBasis: revenueCagr != null ? { revenueGrowth: `historisk CAGR (${history.length} år)` } : undefined,
    history: history.length ? history : undefined,

    dataQuality: {
      source: "Avanza (publik webbdata, ej officiellt API)",
      notes: [
        "Avanzas publika webbdata är inofficiell och kan ändras utan förvarning.",
        history.length
          ? `Analytikerprognoser saknas, så tillväxten bygger på omsättningens utveckling ${history[0].fiscalYear}–${history[history.length - 1].fiscalYear}.`
          : "Historik och analytikerprognoser saknas, så tillväxten skattas som hållbar tillväxttakt (ROE × återinvesteringsgrad).",
        "EBITDA och skuld/kassa saknas, så DCF (fritt kassaflöde) och EV/EBITDA kan inte beräknas.",
      ],
    },
  };
}

/** Revenue, net profit and EPS per fiscal year, oldest first. */
function yearlyHistory(analysis: z.infer<typeof StockAnalysisSchema> | null): YearlyFinancials[] {
  const years = new Map<number, YearlyFinancials>();
  const add = (series: { financialYear: number; value?: number | null }[] | undefined, field: "revenue" | "netIncome" | "eps") => {
    for (const { financialYear, value } of series ?? []) {
      if (value == null) continue;
      const year = years.get(financialYear) ?? { fiscalYear: String(financialYear) };
      year[field] = value;
      years.set(financialYear, year);
    }
  };
  add(analysis?.companyFinancialsByYear?.sales, "revenue");
  add(analysis?.companyFinancialsByYear?.netProfit, "netIncome");
  add(analysis?.companyKeyRatiosByYear?.earningsPerShare, "eps");
  return [...years.entries()].sort(([a], [b]) => a - b).map(([, year]) => year);
}
