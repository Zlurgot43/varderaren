// Routes a ticker to the right data source: Avanza for Stockholm listings
// ("VOLV-B.ST"); for US listings, FMP with a real-time Twelve Data quote,
// falling back to Avanza for symbols outside FMP's free plan.

import type { FinancialData, Market } from "@/lib/types";
import { NotInFreePlanError, NotValuableError } from "@/lib/errors";
import { fetchAvanzaData } from "@/lib/providers/avanza";
import { fetchFmpData, fetchFmpPeerSnapshot } from "@/lib/providers/fmp";
import { fetchTwelveDataQuote } from "@/lib/providers/twelvedata";

/**
 * "VOLV-B.ST" → SE, "AAPL" or "BRK.B" → US. Any other exchange suffix of two
 * or more letters ("005930.KS") is unsupported: the free data sources don't
 * cover those markets.
 */
export function detectMarket(ticker: string): Market | null {
  const t = ticker.trim();
  if (/\.ST$/i.test(t)) return "SE";
  return /\.[A-Z]{2,}$/i.test(t) ? null : "US";
}

function requireMarket(ticker: string): Market {
  const market = detectMarket(ticker);
  if (!market) {
    throw new NotValuableError(
      `${ticker.trim().toUpperCase()} är noterad på en börs som inte stöds. Sök på amerikanska tickers (t.ex. AAPL) eller Stockholmsbörsen (t.ex. VOLV-B.ST).`,
    );
  }
  return market;
}

/** Runs `primary`; if the symbol is outside FMP's free plan, Avanza's US listing is tried instead. */
async function withAvanzaFallback(ticker: string, primary: () => Promise<FinancialData>): Promise<FinancialData> {
  try {
    return await primary();
  } catch (err) {
    if (!(err instanceof NotInFreePlanError)) throw err;
    const data = await fetchAvanzaData(ticker, "US").catch(() => {
      throw err;
    });
    data.dataQuality.notes.unshift(`${err.message} Uppgifterna kommer därför från Avanza.`);
    return data;
  }
}

async function fetchUsData(ticker: string): Promise<FinancialData> {
  const [data, quote] = await Promise.all([fetchFmpData(ticker), fetchTwelveDataQuote(ticker)]);
  if (quote) {
    data.price = quote.price;
    data.priceChangePct = Number.isFinite(quote.percentChange) ? quote.percentChange : data.priceChangePct;
    data.dataQuality.source = "Financial Modeling Prep, realtidskurs från Twelve Data";
  } else {
    data.dataQuality.notes.push("Realtidskurs från Twelve Data saknas, så FMP:s senaste kurs används.");
  }
  return data;
}

export async function fetchFinancialData(ticker: string): Promise<FinancialData> {
  return requireMarket(ticker) === "SE" ? fetchAvanzaData(ticker) : withAvanzaFallback(ticker, () => fetchUsData(ticker));
}

/** The lighter fetch used for peer companies in the relative valuation. */
export async function fetchPeerSnapshot(ticker: string): Promise<FinancialData> {
  return requireMarket(ticker) === "SE"
    ? fetchAvanzaData(ticker)
    : withAvanzaFallback(ticker, () => fetchFmpPeerSnapshot(ticker));
}
