import type { FinancialData, PeerCompany, ValuationAssumptions } from "@/lib/types";

/** Round-number assumptions so expected values can be worked out by hand. */
export const assumptions: ValuationAssumptions = {
  market: "US",
  riskFreeRate: 0.05,
  riskFreeSource: "test",
  equityRiskPremium: 0.05,
  equityRiskPremiumSource: "test",
  terminalGrowth: 0.02,
  debtSpread: 0.01,
  aaaSpread: 0.01,
  statutoryTaxRate: 0.2,
};

/** A profitable, moderately leveraged industrial company with a full data set. */
export function company(overrides: Partial<FinancialData> = {}): FinancialData {
  return {
    ticker: "TEST",
    companyName: "Test AB",
    market: "US",
    currency: "USD",
    sector: "Industrials",
    industry: "Machinery",
    price: 100,
    hasMarketPrice: true,
    marketCap: 10_000,
    sharesOutstanding: 100,
    beta: 1,
    epsTtm: 6,
    revenuePerShare: 50,
    ebitdaTtm: 1_200,
    fcfTtm: 700,
    bookValuePerShare: 30,
    totalDebt: 2_000,
    totalCash: 500,
    roe: 0.2,
    netMargin: 0.12,
    payoutRatio: 0.4,
    revenueGrowth: 0.05,
    epsGrowth: 0.08,
    ebitdaGrowth: 0.06,
    fcfGrowth: 0.06,
    dataQuality: { source: "test", notes: [] },
    ...overrides,
  };
}

export function peer(overrides: Partial<PeerCompany> = {}): PeerCompany {
  return { ticker: "PEER", name: "Peer Inc.", rationale: "", resolved: true, pe: 15, evEbitda: 10, ps: 2, ...overrides };
}
