// Builds FinancialData from figures extracted out of uploaded annual
// reports. Works for listed and private companies alike: there is no share
// price, so the UI shows an absolute value per share instead of an upside.

import type { FinancialData, Market } from "@/lib/types";
import type { ExtractedCompanyData } from "@/lib/ai/extract";
import { NotValuableError } from "@/lib/errors";
import { computeCagr } from "@/lib/valuation/cagr";

const CAGR_BASIS = "historisk CAGR ur rapporterna";

/** Cost-of-capital assumptions exist for USD and SEK; other currencies use the US set as a global baseline. */
function marketFor(currency: string): Market {
  return currency.toUpperCase() === "SEK" ? "SE" : "US";
}

export function buildManualFinancialData(extracted: ExtractedCompanyData, companyName?: string): FinancialData {
  const years = extracted.years;
  if (!years.length) throw new NotValuableError("Inga årsdata kunde läsas ut ur dokumenten.");

  const latest = years[years.length - 1];
  const shares = latest.sharesOutstanding;
  const perShare = (value: number | undefined) => (value != null && shares ? value / shares : undefined);
  const name = companyName ?? extracted.companyName;

  const notes = [
    `Källa: ${years.length} räkenskapsår ur uppladdade dokument (${years[0].fiscalYear}–${latest.fiscalYear}).`,
    "Ingen marknadskurs finns, så värdet är en absolut uppskattning per aktie.",
    "Beta saknas, så avkastningskravet utgår från marknadens genomsnitt (beta 1,0).",
    ...extracted.warnings,
  ];

  // Without a share price there is no market capitalization to weight debt
  // against in the WACC; book equity stands in for it.
  const marketCap = latest.totalEquity != null && latest.totalEquity > 0 ? latest.totalEquity : undefined;
  if (marketCap) notes.push("WACC väger skulden mot bokfört eget kapital, eftersom marknadsvärde saknas.");

  return {
    ticker: "",
    companyName: name,
    market: marketFor(extracted.currency),
    currency: extracted.currency,
    sector: extracted.sector ?? undefined,
    industry: extracted.industry ?? undefined,

    price: 0,
    hasMarketPrice: false,
    marketCap,
    sharesOutstanding: shares,

    epsTtm: latest.eps ?? perShare(latest.netIncome),
    revenuePerShare: perShare(latest.revenue),
    ebitdaTtm: latest.ebitda,
    fcfTtm: latest.fcf,
    interestExpense: latest.interestExpense,

    bookValuePerShare: perShare(latest.totalEquity),
    totalDebt: latest.totalDebt,
    totalCash: latest.totalCash,

    roe: latest.netIncome != null && latest.totalEquity ? latest.netIncome / latest.totalEquity : undefined,
    netMargin: latest.netIncome != null && latest.revenue ? latest.netIncome / latest.revenue : undefined,

    revenueGrowth: computeCagr(years.map((y) => y.revenue)) ?? undefined,
    epsGrowth: computeCagr(years.map((y) => y.eps)) ?? computeCagr(years.map((y) => y.netIncome)) ?? undefined,
    ebitdaGrowth: computeCagr(years.map((y) => y.ebitda)) ?? undefined,
    fcfGrowth: computeCagr(years.map((y) => y.fcf)) ?? undefined,
    growthBasis: { revenueGrowth: CAGR_BASIS, epsGrowth: CAGR_BASIS, ebitdaGrowth: CAGR_BASIS, fcfGrowth: CAGR_BASIS },

    history: years,
    dataQuality: { source: `Uppladdade dokument (${years.length} år, AI-extraherat)`, notes },
  };
}
