// Runs the seven models and combines them into one weighted fair value.
//
// Everything here is pure, so the browser re-runs it instantly when the
// sensitivity sliders move.

import type {
  FinancialData,
  MarketExpectation,
  ModelId,
  ModelResult,
  PeerCompany,
  SectorProfileId,
  Signal,
  ValuationAssumptions,
  ValuationResult,
} from "@/lib/types";
import { costOfCapital, isPositive } from "@/lib/valuation/assumptions";
import { FORECAST_YEARS, compoundGrowth, impliedGrowth } from "@/lib/valuation/dcf";
import { growthFor } from "@/lib/valuation/growth";
import { MODELS, type ModelContext, type ModelOutcome, type ValuationModel } from "@/lib/valuation/models";

/** Upside beyond ±15 % flips the signal. */
const SIGNAL_THRESHOLD = 0.15;

export function signalFor(upsidePct: number | null): Signal | null {
  if (upsidePct == null || !Number.isFinite(upsidePct)) return null;
  if (upsidePct >= SIGNAL_THRESHOLD) return "KÖPVÄRD";
  if (upsidePct <= -SIGNAL_THRESHOLD) return "DYR";
  return "NEUTRAL";
}

interface SectorProfile {
  id: SectorProfileId;
  /** Base weights; models left out carry no weight. */
  weights: Partial<Record<ModelId, number>>;
  /** Shown with their value but no weight, with the reason why. */
  reference: Partial<Record<ModelId, string>>;
  /** Not run at all, because they don't fit this kind of company. */
  notApplicable: Partial<Record<ModelId, string>>;
  /** The assets are carried at fair value, so book value is the net asset value (see models.ts, P/B). */
  assetsAtFairValue?: boolean;
  note?: string;
}

const GRAHAM_REFERENCE =
  "Referens: Grahams konstanter bygger på 1960-talets amerikanska obligationsräntor, och formeln överreagerar på hög tillväxt.";

/**
 * Three families of roughly a third each, so that no single set of inputs
 * dominates: equity models driven by earnings, ROE and the cost of equity
 * (DCF on EPS 20 %, P/E 10 %, P/B 5 %), firm models driven by cash flow,
 * EBITDA and WACC (DCF on free cash flow 20 %, EV/EBITDA 15 %), and the
 * market check against peers (30 %).
 */
const STANDARD_WEIGHTS: Partial<Record<ModelId, number>> = {
  dcf_eps: 0.2,
  pe: 0.1,
  pb: 0.05,
  dcf_fcf: 0.2,
  ev_ebitda: 0.15,
  relative: 0.3,
};

/**
 * For banks and insurers, debt is raw material rather than financing, so
 * free cash flow and EV/EBITDA say little; book value against ROE carries
 * the weight instead.
 */
const BANK_WEIGHTS: Partial<Record<ModelId, number>> = { dcf_eps: 0.25, pe: 0.15, pb: 0.3, relative: 0.3 };
const BALANCE_SHEET_NOT_APPLICABLE = "Inte meningsfull här: skulden är en del av verksamheten, inte dess finansiering.";

/**
 * Property and investment companies carry their properties and holdings at
 * fair value, so their profit is mostly unrealized value changes: a good
 * year on the stock market is not earnings power. Only book value, the
 * net asset value, is left to value them on.
 */
const VALUE_CHANGES_NOT_APPLICABLE =
  "Inte meningsfull här: resultatet består mest av orealiserade värdeförändringar på fastigheter och innehav.";

const PROFILES: Record<SectorProfileId, SectorProfile> = {
  general: { id: "general", weights: STANDARD_WEIGHTS, reference: { graham: GRAHAM_REFERENCE }, notApplicable: {} },
  technology: {
    id: "technology",
    weights: { ...STANDARD_WEIGHTS, pb: 0 },
    reference: {
      graham: GRAHAM_REFERENCE,
      pb: "Referens för teknikbolag: bokfört värde snedvrids av återköp och immateriella tillgångar som inte syns i balansräkningen.",
    },
    notApplicable: {},
  },
  bank: {
    id: "bank",
    weights: BANK_WEIGHTS,
    reference: { graham: GRAHAM_REFERENCE },
    notApplicable: { dcf_fcf: BALANCE_SHEET_NOT_APPLICABLE, ev_ebitda: BALANCE_SHEET_NOT_APPLICABLE },
    note: "Banker och försäkringsbolag värderas här främst på eget kapital mot ROE (P/B), eftersom fritt kassaflöde och EV/EBITDA inte är meningsfulla för dem.",
  },
  netAssetValue: {
    id: "netAssetValue",
    weights: { pb: 1 },
    reference: {},
    notApplicable: {
      dcf_eps: VALUE_CHANGES_NOT_APPLICABLE,
      pe: VALUE_CHANGES_NOT_APPLICABLE,
      relative: VALUE_CHANGES_NOT_APPLICABLE,
      graham: VALUE_CHANGES_NOT_APPLICABLE,
      dcf_fcf: BALANCE_SHEET_NOT_APPLICABLE,
      ev_ebitda: BALANCE_SHEET_NOT_APPLICABLE,
    },
    assetsAtFairValue: true,
    note: "Fastighets- och investmentbolag värderas mot substansvärdet (NAV). Appen har inte bolagens egna substansberäkningar, men fastigheter och innehav redovisas till verkligt värde, så eget kapital ligger nära. Resultatet består då mest av orealiserade värdeförändringar, så vinstmodellerna används inte. En kurs under substansvärdet kan också spegla förvaltningskostnader eller tvivel på hur onoterade innehav är värderade.",
  },
  holdingWithOperations: {
    id: "holdingWithOperations",
    weights: STANDARD_WEIGHTS,
    reference: { graham: GRAHAM_REFERENCE },
    notApplicable: {},
    note: "Bolaget räknas som investmentbolag men har en egen verksamhet med intäkter. Då är det egna kapitalet inget substansvärde, eftersom dotterbolag och förvärvade verksamheter står till anskaffningsvärde, så bolaget värderas på vinst och kassaflöde som andra rörelsedrivande bolag.",
  },
};

const PROPERTY = /\b(real estate|reits?|fastighet\w*)\b/i;
const INVESTMENT_COMPANY = /\binvestmentbolag\b/i;
const BANK = /\b(bank\w*|insurance|reinsurance|försäkring\w*|capital markets|mortgages?|konsumentkredit)\b/i;
const TECH =
  /\b(technology|software|semiconductors?|internet|saas|it|teknologi|informationsteknik|mjukvara|programvara|halvledare)\b/i;

/**
 * Revenue relative to equity above which an investment company runs a
 * business of its own. Holding companies earn dividends and value changes,
 * not revenue: Avanza reports none for Investor, Industrivärden or Kinnevik,
 * and about 1 % of equity for Spiltan. Those with consolidated subsidiaries
 * or a fee business report 15–110 % (Lundbergs, EQT, Latour, Ratos).
 */
const OWN_OPERATIONS_REVENUE_TO_EQUITY = 0.05;

function hasOwnOperations({ revenuePerShare, bookValuePerShare }: Pick<FinancialData, "revenuePerShare" | "bookValuePerShare">) {
  if (!isPositive(revenuePerShare)) return false;
  return !isPositive(bookValuePerShare) || revenuePerShare / bookValuePerShare >= OWN_OPERATIONS_REVENUE_TO_EQUITY;
}

/**
 * Picks the weighting profile from the sector and industry names (English
 * from FMP, Swedish from Avanza). Book value stands in for net asset value
 * only when the assets are carried at fair value: for property companies,
 * and for investment companies that only hold stakes in others.
 */
export function sectorProfile(
  data: Pick<FinancialData, "sector" | "industry" | "revenuePerShare" | "bookValuePerShare">,
): SectorProfileId {
  const text = `${data.sector ?? ""} ${data.industry ?? ""}`;
  if (PROPERTY.test(text)) return "netAssetValue";
  if (INVESTMENT_COMPANY.test(text)) return hasOwnOperations(data) ? "holdingWithOperations" : "netAssetValue";
  if (BANK.test(text)) return "bank";
  if (TECH.test(text)) return "technology";
  return "general";
}

export interface ValuationOverrides {
  /** Sensitivity sliders, in percentage points (2 = +2 %-enheter). */
  growthDeltaPp?: number;
  discountDeltaPp?: number;
}

function toResult(model: ValuationModel, profile: SectorProfile, ctx: ModelContext): ModelResult {
  const notApplicable = profile.notApplicable[model.id];
  const outcome: ModelOutcome = notApplicable ? { excluded: notApplicable } : model.evaluate(ctx);
  const referenceReason = profile.reference[model.id];
  const base = {
    id: model.id,
    label: model.label,
    methodology: model.methodology,
    baseWeight: referenceReason ? 0 : (profile.weights[model.id] ?? 0),
    normalizedWeight: 0,
    isReference: referenceReason != null,
    referenceReason,
  };
  if ("excluded" in outcome || !Number.isFinite(outcome.value)) {
    const reason = "excluded" in outcome ? outcome.excluded : "Modellen gav inget giltigt värde.";
    return { ...base, fairValue: null, upsidePct: null, signal: null, excluded: true, excludedReason: reason };
  }
  const price = ctx.data.price;
  const upsidePct = price > 0 ? (outcome.value - price) / price : null;
  return {
    ...base,
    fairValue: outcome.value,
    upsidePct,
    signal: signalFor(upsidePct),
    excluded: false,
    inputsNote: outcome.inputs,
    calculation: outcome.calculation,
  };
}

/** What the share price implies about earnings growth, next to what the models assume. */
function marketExpectation(ctx: ModelContext, modelGrowth: number | undefined): MarketExpectation | null {
  const { data, assumptions, capital } = ctx;
  const eps = data.epsTtm;
  if (!data.hasMarketPrice || !isPositive(eps) || modelGrowth == null) return null;
  const roe = isPositive(data.roe) ? data.roe : undefined;
  const terminal = assumptions.terminalGrowth;
  const implied = impliedGrowth(eps, data.price, terminal, capital.costOfEquity, roe);
  if (implied == null) return null;

  const impliedCagr = compoundGrowth(implied, terminal);
  const modelCagr = compoundGrowth(modelGrowth, terminal);
  return {
    eps,
    impliedNearTerm: implied,
    impliedCagr,
    impliedEps: eps * (1 + impliedCagr) ** FORECAST_YEARS,
    modelCagr,
    modelEps: eps * (1 + modelCagr) ** FORECAST_YEARS,
  };
}

export function runValuation(
  data: FinancialData,
  peers: PeerCompany[],
  assumptions: ValuationAssumptions,
  overrides: ValuationOverrides = {},
): ValuationResult {
  const growthDeltaPp = overrides.growthDeltaPp ?? 0;
  const capital = costOfCapital(data, assumptions, overrides.discountDeltaPp ?? 0);
  const profile = PROFILES[sectorProfile(data)];
  const ctx: ModelContext = {
    data,
    peers,
    assumptions,
    capital,
    growthDeltaPp,
    // Assets at fair value are expected to earn what the market requires of them in the base case.
    fairValueReturn: profile.assetsAtFairValue ? costOfCapital(data, assumptions).costOfEquity : undefined,
  };

  const models = MODELS.map((model) => toResult(model, profile, ctx));

  const weighted = models.filter(
    (m): m is ModelResult & { fairValue: number } => m.fairValue != null && m.baseWeight > 0,
  );
  const totalWeight = weighted.reduce((sum, m) => sum + m.baseWeight, 0);
  for (const m of weighted) m.normalizedWeight = m.baseWeight / totalWeight;

  const fairValue = weighted.length ? weighted.reduce((sum, m) => sum + m.fairValue * m.normalizedWeight, 0) : null;
  const upsidePct = fairValue != null && data.price > 0 ? (fairValue - data.price) / data.price : null;
  const values = weighted.map((m) => m.fairValue);
  const epsGrowth = isPositive(data.epsTtm) ? growthFor("earnings", data, assumptions, growthDeltaPp) : null;

  return {
    models,
    consensus: {
      fairValue,
      upsidePct,
      signal: signalFor(upsidePct),
      includedModels: weighted.map((m) => m.id),
      range: values.length ? { low: Math.min(...values), high: Math.max(...values) } : null,
    },
    capital,
    profile: { id: profile.id, note: profile.note },
    epsGrowth,
    // Profit that is mostly value changes says nothing about what the price assumes.
    expectation: profile.assetsAtFairValue ? null : marketExpectation(ctx, epsGrowth?.rate),
  };
}
