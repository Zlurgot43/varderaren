// Domain types shared by the data providers, the valuation engine, the AI
// layer and the UI.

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
  fcfTtm?: number;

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
  baseWeight: number;
  /** Share of the consensus after excluded and reference models are dropped. */
  normalizedWeight: number;
}

export interface ConsensusResult {
  fairValue: number | null;
  upsidePct: number | null;
  signal: Signal | null;
  includedModels: ModelId[];
}

export interface GrowthEstimate {
  rate: number;
  /** Plain-language origin of the rate, shown next to it in the UI. */
  source: string;
}

export interface CostOfCapital {
  costOfEquity: number;
  wacc: number;
  /** True when debt or market value is unknown and the WACC falls back to the cost of equity. */
  equityOnly: boolean;
}

export interface ValuationResult {
  models: ModelResult[];
  consensus: ConsensusResult;
  capital: CostOfCapital;
  /** The near-term EPS growth the models assume; null without positive earnings. */
  epsGrowth: GrowthEstimate | null;
  /** Reverse DCF: the near-term EPS growth at which the EPS-based DCF equals the current price. */
  impliedEpsGrowth: number | null;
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

export interface AnalysisText {
  summary: string;
  strengths: string[];
  risks: string[];
  valuationComments: string[];
  conclusion: string;
}

export interface AnalyzeResponse {
  data: FinancialData;
  assumptions: ValuationAssumptions;
  peers: PeerCompany[];
  valuation: ValuationResult;
  analysis: AnalysisText | null;
  analysisError?: string;
  /** Set when the response was served from the cache: when it was first computed (epoch ms). */
  cachedAt?: number;
}
