// Live risk-free rates, cached for a few hours.
//
// US: the 20-year Treasury yield, the maturity Kroll pairs with its
// recommended equity risk premium, floored at Kroll's normalized 3.5 %.
// Sweden: the 10-year government bond yield from Riksbanken's open API.
// When a source is down, the static defaults in MARKET_DEFAULTS are used.

import { z } from "zod";
import type { Market, ValuationAssumptions } from "@/lib/types";
import { getOrSet } from "@/lib/cache";
import { fmpGet } from "@/lib/providers/fmp";
import { MARKET_DEFAULTS } from "@/lib/valuation/assumptions";
import { formatPlainPercent } from "@/lib/format";

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const KROLL_NORMALIZED_US_RATE = 0.035;

interface RiskFreeRate {
  rate: number;
  source: string;
}

const RiksbankObservation = z.object({ date: z.string(), value: z.number() });

async function usRiskFreeRate(): Promise<RiskFreeRate> {
  const [latest] = await fmpGet<{ date: string; year20?: number }[]>("/treasury-rates");
  if (latest?.year20 == null) throw new Error("Ingen 20-årsränta i svaret.");
  const spot = latest.year20 / 100;
  return spot >= KROLL_NORMALIZED_US_RATE
    ? { rate: spot, source: `20-årig amerikansk statsobligation, ${latest.date}` }
    : { rate: KROLL_NORMALIZED_US_RATE, source: `Krolls normaliserade ränta (spot ${formatPlainPercent(spot, 2)}, ${latest.date})` };
}

async function seRiskFreeRate(): Promise<RiskFreeRate> {
  const res = await fetch("https://api.riksbank.se/swea/v1/Observations/Latest/SEGVB10YC", { cache: "no-store" });
  if (!res.ok) throw new Error(`Riksbanken svarade ${res.status}.`);
  const { date, value } = RiksbankObservation.parse(await res.json());
  return { rate: value / 100, source: `10-årig svensk statsobligation, ${date} (Riksbanken)` };
}

/** The live rate, or an error; getAssumptions adds the cache and the fallback. */
export function fetchRiskFreeRate(market: Market): Promise<RiskFreeRate> {
  return market === "US" ? usRiskFreeRate() : seRiskFreeRate();
}

export async function getAssumptions(market: Market): Promise<ValuationAssumptions> {
  const defaults = MARKET_DEFAULTS[market];
  try {
    const { value } = await getOrSet(`risk-free:${market}`, CACHE_TTL_MS, () => fetchRiskFreeRate(market));
    return { ...defaults, riskFreeRate: value.rate, riskFreeSource: value.source };
  } catch {
    return defaults;
  }
}
