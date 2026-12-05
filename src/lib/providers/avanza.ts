// Avanza: data for Swedish stocks, and the fallback for US stocks outside
// Financial Modeling Prep's free plan.
//
// No free official API covers Nasdaq Stockholm fundamentals, so this uses
// the public, unauthenticated JSON endpoints behind avanza.se's own stock
// pages. They are undocumented and may change; failures surface as errors
// rather than silently missing data.
//
// The data is a current snapshot: there is no multi-year history, EBITDA or
// debt/cash split without logging in. The models that need those inputs are
// excluded instead of being fed guesses.

import type { FinancialData, Market } from "@/lib/types";
import { NotValuableError } from "@/lib/errors";

const BASE = "https://www.avanza.se/_api";
const HEADERS = {
  "Content-Type": "application/json",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
};

interface SearchHit {
  type: string;
  /** e.g. "Volvo B (VOLV B)" */
  title: string;
  orderBookId: string;
  flagCode: string;
}

interface Amount {
  value: number;
}

interface StockGuide {
  name: string;
  /** Most specific first, e.g. [Telekomutrustning, Telekommunikation, Teknologi]. */
  sectors?: { sectorName: string }[];
  listing: { currency: string };
  keyIndicators: {
    beta?: number;
    returnOnEquity?: number;
    netMargin?: number;
    directYield?: number;
    marketCapital?: Amount;
    equityPerShare?: Amount;
    turnoverPerShare?: Amount;
    earningsPerShare?: Amount;
  };
  quote: { last: number; changePercent: number };
}

interface StockDetails {
  stock?: { numberOfShares?: number };
  company?: { totalNumberOfShares?: number };
}

async function avanzaJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { headers: HEADERS, cache: "no-store", ...init });
  if (!res.ok) throw new Error(`Avanza ${path} misslyckades (${res.status}).`);
  return res.json() as Promise<T>;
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
async function findOrderBookId(ticker: string, market: Market): Promise<string> {
  const symbol = toAvanzaSymbol(ticker);
  const { hits = [] } = await avanzaJson<{ hits?: SearchHit[] }>("/search/filtered-search", {
    method: "POST",
    body: JSON.stringify({ query: symbol, searchFilter: { types: ["STOCK"] } }),
  });
  const onMarket = hits.filter((hit) => hit.type === "STOCK" && hit.flagCode === market);
  const hit =
    onMarket.find((h) => h.title.toUpperCase().endsWith(`(${symbol})`)) ?? (market === "SE" ? onMarket[0] : undefined);
  if (!hit) throw new NotValuableError(`Hittade ingen aktie med tickern ${ticker.trim().toUpperCase()} hos Avanza.`);
  return hit.orderBookId;
}

export async function fetchAvanzaData(ticker: string, market: Market = "SE"): Promise<FinancialData> {
  const id = await findOrderBookId(ticker, market);
  const [guide, details] = await Promise.all([
    avanzaJson<StockGuide>(`/market-guide/stock/${id}`),
    avanzaJson<StockDetails>(`/market-guide/stock/${id}/details`).catch(() => null),
  ]);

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

    dataQuality: {
      source: "Avanza (publik webbdata, ej officiellt API)",
      notes: [
        "Avanzas publika webbdata är inofficiell och kan ändras utan förvarning.",
        "Historik och analytikerprognoser saknas, så tillväxten skattas som hållbar tillväxttakt (ROE × återinvesteringsgrad).",
        "EBITDA och skuld/kassa saknas, så DCF (fritt kassaflöde) och EV/EBITDA kan inte beräknas.",
      ],
    },
  };
}
