// Domain types shared by the data providers, the valuation engine, the AI
// layer and the UI.

import type { AnalysisText } from "@/lib/ai/analysis";

export type Market = "US" | "SE";

export type ModelId = "dcf_eps" | "dcf_fcf" | "pe" | "ev_ebitda" | "relative" | "pb" | "graham";

export type Signal = "KÖPVÄRD" | "NEUTRAL" | "DYR";

export type GrowthField = "revenueGrowth" | "epsGrowth" | "ebitdaGrowth" | "fcfGrowth";

/**
 * One company's fundamentals, normalized across data sources. Only identity
 * and price are guaranteed: FMP, Avanza and uploaded annual reports each
 * expose a different subset, and every model checks for the inputs it needs.
 * Money is in `currency`; ratios and growth rates are decimals (0.15 = 15 %).
 */
export interface FinancialData {
  ticker: string;
  companyName: string;
  market: Market;
  currency: string;
  sector?: string;
  industry?: string;
  /** The data source's own description of the business; sector labels alone can be coarse. */
  description?: string;

  /** 0 when there is no market price, i.e. a company valued from uploaded reports. */
  price: number;
  hasMarketPrice: boolean;
  /** Today's price change in percent (1.5 means +1.5 %). */
  priceChangePct?: number;
  marketCap?: number;
  sharesOutstanding?: number;
  beta?: number;

  epsTtm?: number;
  revenuePerShare?: number;
  ebitdaTtm?: number;
  /** Operating cash flow minus capital expenditure: after interest, so the equity holders' view. */
  fcfTtm?: number;
  /** Interest expense, as a positive number. */
  interestExpense?: number;

  bookValuePerShare?: number;
  totalDebt?: number;
  totalCash?: number;

  roe?: number;
  netMargin?: number;
  payoutRatio?: number;
  effectiveTaxRate?: number;

  /** Expected annual growth per driver: forward analyst consensus where it exists, otherwise historical CAGR. */
  revenueGrowth?: number;
  epsGrowth?: number;
  ebitdaGrowth?: number;
  fcfGrowth?: number;
  /** Where each growth rate comes from, e.g. "analytikerprognos" or "historisk CAGR". */
  growthBasis?: Partial<Record<GrowthField, string>>;

  /** Wall Street's price-target consensus (US only). Shown for comparison, never used as a model input. */
  analystPriceTarget?: { low: number; high: number; median: number };

  /** Annual figures, oldest first, for the charts. */
  history?: YearlyFinancials[];

  dataQuality: { source: string; notes: string[] };
}

export interface YearlyFinancials {
  fiscalYear: string;
  revenue?: number;
  ebitda?: number;
  netIncome?: number;
  eps?: number;
  fcf?: number;
  operatingCashFlow?: number;
  interestExpense?: number;
  totalDebt?: number;
  totalCash?: number;
  totalEquity?: number;
  sharesOutstanding?: number;
}

/** Capital-market inputs behind one valuation. Returned to the UI so every assumption is visible. */
export interface ValuationAssumptions {
  market: Market;
  riskFreeRate: number;
  /** Where the risk-free rate came from, e.g. "20-årig amerikansk statsobligation, 2026-12-04". */
  riskFreeSource: string;
  equityRiskPremium: number;
  equityRiskPremiumSource: string;
  terminalGrowth: number;
  /** Spread over the risk-free rate for the pre-tax cost of debt. */
  debtSpread: number;
  /** Spread over the risk-free rate approximating an AAA corporate bond yield (Y in Graham's formula). */
  aaaSpread: number;
  statutoryTaxRate: number;
}

export interface ModelResult {
  id: ModelId;
  label: string;
  methodology: string;
  /** Fair value per share; null when the model is excluded. */
  fairValue: number | null;
  upsidePct: number | null;
  signal: Signal | null;
  excluded: boolean;
  /** Why the model could not produce a value. */
  excludedReason?: string;
  /** Reference models are shown for context but carry no weight in the consensus. */
  isReference: boolean;
  referenceReason?: string;
  /** The inputs behind the value, in plain language. */
  inputsNote?: string;
  /** The calculation with the actual numbers filled in, one step per line. */
  calculation?: string[];
  baseWeight: number;
  /** Share of the consensus after excluded and reference models are dropped. */
  normalizedWeight: number;
}

export interface ConsensusResult {
  fairValue: number | null;
  upsidePct: number | null;
  signal: Signal | null;
  includedModels: ModelId[];
  /** Lowest and highest value among the weighted models: how much they disagree. */
  range: { low: number; high: number } | null;
}

/**
 * Which set of weights applies. Banks and insurers ("bank") and property and
 * investment companies ("netAssetValue") are valued mainly on book value.
 * Investment companies that run businesses of their own
 * ("holdingWithOperations") are valued on earnings like other companies.
 */
export type SectorProfileId = "general" | "technology" | "bank" | "netAssetValue" | "holdingWithOperations";

/** The reverse DCF, translated into what the share price assumes about earnings. */
export interface MarketExpectation {
  eps: number;
  /** Year-1 EPS growth at which the EPS DCF equals the share price. */
  impliedNearTerm: number;
  /** That growth path as one compound annual rate over the forecast horizon, and the EPS it ends at. */
  impliedCagr: number;
  impliedEps: number;
  /** The same for the growth the models assume. */
  modelCagr: number;
  modelEps: number;
}

export interface GrowthEstimate {
  rate: number;
  /** Plain-language origin of the rate, shown next to it in the UI. */
  source: string;
}

export interface CostOfCapital {
  /** The beta behind the cost of equity: the reported one adjusted toward 1, or 1 when none is reported. */
  beta: number;
  costOfEquity: number;
  wacc: number;
  /** True when debt or market value is unknown and the WACC falls back to the cost of equity. */
  equityOnly: boolean;
}

export interface ValuationResult {
  models: ModelResult[];
  consensus: ConsensusResult;
  capital: CostOfCapital;
  profile: { id: SectorProfileId; note?: string };
  /** The near-term EPS growth the models assume; null without positive earnings. */
  epsGrowth: GrowthEstimate | null;
  /** Null without a share price, positive earnings, or growth that creates value. */
  expectation: MarketExpectation | null;
}

export interface PeerCompany {
  ticker: string;
  name: string;
  rationale: string;
  resolved: boolean;
  /** Why the peer's data could not be used. */
  unresolvedReason?: string;
  pe?: number | null;
  evEbitda?: number | null;
  ps?: number | null;
}

/** The written analysis; its shape is defined by the Zod schema that validates Gemini's response. */
export type { AnalysisText };

/** The company data an analysis starts from, with the market assumptions it is valued under. */
export interface CompanyAnalysis {
  data: FinancialData;
  assumptions: ValuationAssumptions;
  /** Set when served from the cache: when the data was fetched (epoch ms). */
  cachedAt?: number;
  /** Set in demo mode: when the bundled snapshot was recorded. */
  recordedAt?: string;
}

/**
 * One step of a streamed analysis, sent as newline-delimited JSON in this
 * order. The page shows the valuation after the first event and fills in
 * the relative valuation and the text as the rest arrive. The valuation
 * itself is computed in the browser from these inputs.
 */
export type AnalysisEvent =
  | ({ type: "company" } & CompanyAnalysis)
  | { type: "peers"; peers: PeerCompany[]; note?: string }
  | { type: "analysis"; analysis: AnalysisText }
  | { type: "analysisError"; error: string };
