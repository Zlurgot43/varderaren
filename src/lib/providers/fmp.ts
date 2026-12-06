// Financial Modeling Prep: fundamentals, analyst estimates and price targets
// for US-listed stocks. Only the `/stable/*` API is used (the legacy
// `/api/v3/*` endpoints are retired), and the free plan covers US listings
// only. All amounts are in whole currency units.

import type { FinancialData, GrowthField, YearlyFinancials } from "@/lib/types";
import { NotInFreePlanError, NotValuableError } from "@/lib/errors";
import { computeCagr } from "@/lib/valuation/cagr";

const BASE = "https://financialmodelingprep.com/stable";

function apiKey(): string {
  const key = process.env.FMP_API_KEY;
  if (!key) throw new Error("FMP_API_KEY saknas i miljövariablerna.");
  return key;
}

export async function fmpGet<T>(path: string, params: Record<string, string> = {}): Promise<T> {
  const url = new URL(`${BASE}${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set("apikey", apiKey());

  const res = await fetch(url, { cache: "no-store" });
  if (res.status === 402) {
    // The free plan only covers a subset of symbols.
    throw new NotInFreePlanError(`${params.symbol ?? "Datan"} ingår inte i Financial Modeling Prep:s gratisnivå.`);
  }
  const text = await res.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`FMP ${path}: ogiltigt svar (${res.status}).`);
  }
  if (!res.ok) throw new Error(`FMP ${path} misslyckades (${res.status}): ${text.slice(0, 200)}`);
  if (json && typeof json === "object" && "Error Message" in json) {
    throw new Error(`FMP ${path}: ${String(json["Error Message"])}`);
  }
  return json as T;
}

interface FmpProfile {
  price: number;
  marketCap: number;
  beta: number;
  companyName: string;
  currency: string;
  industry: string;
  sector: string;
  isEtf?: boolean;
  isFund?: boolean;
}

interface FmpQuote {
  price?: number;
  changePercentage?: number;
  marketCap?: number;
  sharesOutstanding?: number;
}

interface FmpKeyMetrics {
  returnOnEquity?: number;
}

interface FmpRatios {
  netProfitMargin?: number;
  dividendPayoutRatio?: number;
}

interface FmpIncomeStatement {
  date?: string;
  fiscalYear?: string;
  reportedCurrency?: string;
  revenue?: number;
  ebitda?: number;
  netIncome?: number;
  eps?: number;
  epsDiluted?: number;
  incomeTaxExpense?: number;
  incomeBeforeTax?: number;
  interestExpense?: number;
}

interface FmpBalanceSheet {
  cashAndCashEquivalents?: number;
  shortTermInvestments?: number;
  totalDebt?: number;
  shortTermDebt?: number;
  longTermDebt?: number;
  totalStockholdersEquity?: number;
}

interface FmpCashFlow {
  date?: string;
  netCashProvidedByOperatingActivities?: number;
  investmentsInPropertyPlantAndEquipment?: number;
  freeCashFlow?: number;
}

interface FmpEstimate {
  date: string;
  revenueAvg?: number;
  ebitdaAvg?: number;
  epsAvg?: number;
}

interface FmpPriceTarget {
  targetHigh?: number;
  targetLow?: number;
  targetMedian?: number;
}

const eps = (inc?: FmpIncomeStatement) => inc?.epsDiluted ?? inc?.eps;

function freeCashFlow(cf?: FmpCashFlow): number | undefined {
  if (cf?.freeCashFlow != null) return cf.freeCashFlow;
  const ocf = cf?.netCashProvidedByOperatingActivities;
  const capex = cf?.investmentsInPropertyPlantAndEquipment; // reported as a negative number
  return ocf != null && capex != null ? ocf + capex : undefined;
}

function totalDebt(bs?: FmpBalanceSheet): number | undefined {
  if (bs?.totalDebt != null) return bs.totalDebt;
  return bs?.shortTermDebt != null && bs.longTermDebt != null ? bs.shortTermDebt + bs.longTermDebt : undefined;
}

function totalCash(bs?: FmpBalanceSheet): number | undefined {
  return bs?.cashAndCashEquivalents != null ? bs.cashAndCashEquivalents + (bs.shortTermInvestments ?? 0) : undefined;
}

/**
 * ADRs and other foreign filers report in their home currency while the
 * share trades in USD, which would make every per-share figure meaningless.
 */
function assertSameCurrency(ticker: string, priceCurrency: string, statement?: FmpIncomeStatement) {
  const reported = statement?.reportedCurrency;
  if (reported && reported !== priceCurrency) {
    throw new NotValuableError(
      `${ticker} redovisar i ${reported} men handlas i ${priceCurrency}. Valutaomräkning stöds inte, så bolaget kan inte värderas.`,
    );
  }
}

/**
 * Next year's expected growth from the analyst consensus. The estimates
 * table also contains already-reported years, so only fiscal years after
 * the latest reported one count. With two future years, growth is measured
 * estimate-to-estimate: both figures then share one modelling basis, whereas
 * dividing an estimate by a reported figure mixes an outdated forecast basis
 * with the actual outcome.
 */
function forwardGrowth(
  latestActual: number | undefined,
  latestActualDate: string | undefined,
  estimates: FmpEstimate[] | null,
  field: "revenueAvg" | "ebitdaAvg" | "epsAvg",
): number | undefined {
  if (!estimates?.length || !latestActualDate) return undefined;
  const cutoff = Date.parse(latestActualDate);
  const future = estimates
    .filter((e) => Date.parse(e.date) > cutoff && (e[field] ?? 0) > 0)
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date))
    .map((e) => e[field] as number);

  const growth =
    future.length >= 2
      ? future[1] / future[0] - 1
      : future.length === 1 && latestActual != null && latestActual > 0
        ? future[0] / latestActual - 1
        : undefined;
  return growth != null && Number.isFinite(growth) ? growth : undefined;
}

/** Picks each growth rate (forward estimate, else the CAGR of the history) and records which one it was. */
function growthEstimates(sources: Record<GrowthField, [number | undefined, (number | undefined)[]]>) {
  const values: Partial<Record<GrowthField, number>> = {};
  const basis: Partial<Record<GrowthField, string>> = {};
  for (const field of ["revenueGrowth", "epsGrowth", "ebitdaGrowth", "fcfGrowth"] as const) {
    const [forward, history] = sources[field];
    const cagr = computeCagr(history);
    if (forward != null) {
      values[field] = forward;
      basis[field] = field === "fcfGrowth" ? "analytikerprognos för EBITDA" : "analytikerprognos";
    } else if (cagr != null) {
      values[field] = cagr;
      basis[field] = `historisk CAGR (${history.length} år)`;
    }
  }
  return { values, basis };
}

/** Optional endpoints: a failure becomes a data-quality note instead of failing the analysis. */
async function optional<T>(request: Promise<T>, notes: string[], label: string): Promise<T | null> {
  try {
    return await request;
  } catch (err) {
    notes.push(`${label} kunde inte hämtas (${err instanceof Error ? err.message : "okänt fel"}).`);
    return null;
  }
}

export async function fetchFmpData(ticker: string): Promise<FinancialData> {
  const symbol = ticker.toUpperCase();
  const notes: string[] = [];

  // Profile and quote first, so an unknown ticker, a fund or a symbol outside
  // the free plan (the profile is free for every symbol, the quote is not)
  // costs two calls instead of ten.
  const [profiles, quotes] = await Promise.all([
    fmpGet<FmpProfile[]>("/profile", { symbol }),
    fmpGet<FmpQuote[]>("/quote", { symbol }),
  ]);
  const profile = profiles[0];
  if (!profile) throw new NotValuableError(`Hittade ingen aktie med tickern ${symbol}.`);
  if (profile.isEtf || profile.isFund) throw new NotValuableError(`${symbol} är en fond eller ETF, inte en enskild aktie.`);

  const [keyMetrics, ratios, incomes, balances, cashFlows, estimates, priceTargets] = await Promise.all([
    optional(fmpGet<FmpKeyMetrics[]>("/key-metrics", { symbol, limit: "1" }), notes, "Nyckeltal"),
    optional(fmpGet<FmpRatios[]>("/ratios", { symbol, limit: "1" }), notes, "Marginaler"),
    optional(fmpGet<FmpIncomeStatement[]>("/income-statement", { symbol, limit: "5" }), notes, "Resultaträkning"),
    optional(fmpGet<FmpBalanceSheet[]>("/balance-sheet-statement", { symbol, limit: "1" }), notes, "Balansräkning"),
    optional(fmpGet<FmpCashFlow[]>("/cash-flow-statement", { symbol, limit: "5" }), notes, "Kassaflöde"),
    optional(fmpGet<FmpEstimate[]>("/analyst-estimates", { symbol, period: "annual", limit: "6" }), notes, "Analytikerprognoser"),
    optional(fmpGet<FmpPriceTarget[]>("/price-target-consensus", { symbol }), notes, "Riktkurser"),
  ]);

  const currency = profile.currency || "USD";
  const inc = incomes?.[0]; // statements are newest first
  const cf = cashFlows?.[0];
  const bs = balances?.[0];
  const quote = quotes[0];
  assertSameCurrency(symbol, currency, inc);

  const incomeOldestFirst = [...(incomes ?? [])].reverse();
  const cashFlowOldestFirst = [...(cashFlows ?? [])].reverse();
  if (!estimates?.length) notes.push("Inga analytikerprognoser finns, så tillväxten bygger på historiken.");

  // Forward consensus first, then the multi-year CAGR. Free cash flow has no
  // estimate of its own; forward EBITDA growth tracks it better than a
  // backward-looking CAGR does.
  const ebitdaForward = forwardGrowth(inc?.ebitda, inc?.date, estimates, "ebitdaAvg");
  const growth = growthEstimates({
    revenueGrowth: [forwardGrowth(inc?.revenue, inc?.date, estimates, "revenueAvg"), incomeOldestFirst.map((y) => y.revenue)],
    epsGrowth: [forwardGrowth(eps(inc), inc?.date, estimates, "epsAvg"), incomeOldestFirst.map(eps)],
    ebitdaGrowth: [ebitdaForward, incomeOldestFirst.map((y) => y.ebitda)],
    fcfGrowth: [ebitdaForward, cashFlowOldestFirst.map(freeCashFlow)],
  });

  const cashFlowByDate = new Map(cashFlowOldestFirst.map((c) => [c.date, c]));
  const history: YearlyFinancials[] = incomeOldestFirst
    .filter((year): year is FmpIncomeStatement & { date: string } => Boolean(year.date))
    .map((year) => {
      const yearCashFlow = cashFlowByDate.get(year.date);
      return {
        fiscalYear: year.fiscalYear ?? year.date.slice(0, 4),
        revenue: year.revenue,
        ebitda: year.ebitda,
        netIncome: year.netIncome,
        eps: eps(year),
        fcf: freeCashFlow(yearCashFlow),
        operatingCashFlow: yearCashFlow?.netCashProvidedByOperatingActivities,
      };
    });

  const price = quote?.price ?? profile.price;
  const marketCap = quote?.marketCap ?? profile.marketCap;
  const sharesOutstanding = quote?.sharesOutstanding ?? (marketCap && price ? marketCap / price : undefined);
  const equity = bs?.totalStockholdersEquity;
  const target = priceTargets?.[0];

  return {
    ticker: symbol,
    companyName: profile.companyName,
    market: "US",
    currency,
    sector: profile.sector,
    industry: profile.industry,

    price,
    hasMarketPrice: true,
    priceChangePct: quote?.changePercentage,
    marketCap,
    sharesOutstanding,
    beta: profile.beta,

    epsTtm: eps(inc),
    revenuePerShare: inc?.revenue != null && sharesOutstanding ? inc.revenue / sharesOutstanding : undefined,
    ebitdaTtm: inc?.ebitda,
    fcfTtm: freeCashFlow(cf),
    interestExpense: inc?.interestExpense != null ? Math.abs(inc.interestExpense) : undefined,

    bookValuePerShare: equity != null && sharesOutstanding ? equity / sharesOutstanding : undefined,
    totalDebt: totalDebt(bs),
    totalCash: totalCash(bs),

    roe: keyMetrics?.[0]?.returnOnEquity,
    netMargin: ratios?.[0]?.netProfitMargin,
    payoutRatio: ratios?.[0]?.dividendPayoutRatio,
    effectiveTaxRate:
      inc?.incomeTaxExpense != null && inc.incomeBeforeTax ? inc.incomeTaxExpense / inc.incomeBeforeTax : undefined,

    ...growth.values,
    growthBasis: growth.basis,

    analystPriceTarget:
      target?.targetLow != null && target.targetHigh != null && target.targetMedian != null
        ? { low: target.targetLow, high: target.targetHigh, median: target.targetMedian }
        : undefined,

    history: history.length ? history : undefined,
    dataQuality: { source: "Financial Modeling Prep", notes },
  };
}

/**
 * The three endpoints the relative valuation needs from a peer (price,
 * earnings/EBITDA/revenue, debt/cash) instead of the full ten-call fetch.
 * The quote goes first, so a symbol outside the free plan costs one call.
 */
export async function fetchFmpPeerSnapshot(ticker: string): Promise<FinancialData> {
  const symbol = ticker.toUpperCase();
  const quote = (await fmpGet<FmpQuote[]>("/quote", { symbol }))[0];
  if (!quote?.price) throw new NotValuableError("Ingen kurs hittades.");

  const [incomes, balances] = await Promise.all([
    fmpGet<FmpIncomeStatement[]>("/income-statement", { symbol, limit: "1" }),
    fmpGet<FmpBalanceSheet[]>("/balance-sheet-statement", { symbol, limit: "1" }),
  ]);
  const inc = incomes[0];
  const bs = balances[0];
  assertSameCurrency(symbol, "USD", inc);

  const shares = quote.sharesOutstanding ?? (quote.marketCap ? quote.marketCap / quote.price : undefined);
  return {
    ticker: symbol,
    companyName: symbol,
    market: "US",
    currency: "USD",
    price: quote.price,
    hasMarketPrice: true,
    marketCap: quote.marketCap,
    sharesOutstanding: shares,
    epsTtm: eps(inc),
    ebitdaTtm: inc?.ebitda,
    revenuePerShare: inc?.revenue != null && shares ? inc.revenue / shares : undefined,
    totalDebt: totalDebt(bs),
    totalCash: totalCash(bs),
    dataQuality: { source: "Financial Modeling Prep", notes: [] },
  };
}
