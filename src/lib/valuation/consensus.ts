// Runs the seven models and combines them into one weighted fair value.
//
// Base weights: the two DCFs and the relative valuation 20 % each, P/E and
// EV/EBITDA 15 % each, P/B and Graham 5 % each. Excluded models drop out and
// the remaining weights are rescaled to 100 %. For technology companies P/B
// and Graham become reference models (shown, but 0 % weight): their book
// value is distorted by buybacks and intangible assets that never reach the
// balance sheet.
//
// Everything here is pure, so the browser re-runs it instantly when the
// sensitivity sliders move.

import type {
  FinancialData,
  ModelId,
  ModelResult,
  PeerCompany,
  Signal,
  ValuationAssumptions,
  ValuationResult,
} from "@/lib/types";
import { costOfCapital, isPositive } from "@/lib/valuation/assumptions";
import { impliedGrowth } from "@/lib/valuation/dcf";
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

const TECH_PATTERN =
  /\b(technology|software|semiconductors?|internet|saas|it|teknologi|informationsteknik|mjukvara|programvara|halvledare)\b/i;

export function isTechCompany(data: Pick<FinancialData, "sector" | "industry">): boolean {
  return TECH_PATTERN.test(`${data.sector ?? ""} ${data.industry ?? ""}`);
}

const TECH_REFERENCE_MODELS = new Set<ModelId>(["pb", "graham"]);
const TECH_REFERENCE_REASON =
  "Referensmodell för teknikbolag: bokfört värde snedvrids av återköp och immateriella tillgångar som inte syns i balansräkningen.";

export interface ValuationOverrides {
  /** Sensitivity sliders, in percentage points (2 = +2 %-enheter). */
  growthDeltaPp?: number;
  discountDeltaPp?: number;
}

function toResult(model: ValuationModel, outcome: ModelOutcome, price: number, isReference: boolean): ModelResult {
  const base = {
    id: model.id,
    label: model.label,
    methodology: model.methodology,
    baseWeight: model.baseWeight,
    normalizedWeight: 0,
    isReference,
    referenceReason: isReference ? TECH_REFERENCE_REASON : undefined,
  };
  if ("excluded" in outcome || !Number.isFinite(outcome.value)) {
    const reason = "excluded" in outcome ? outcome.excluded : "Modellen gav inget giltigt värde.";
    return { ...base, fairValue: null, upsidePct: null, signal: null, excluded: true, excludedReason: reason };
  }
  const upsidePct = price > 0 ? (outcome.value - price) / price : null;
  return {
    ...base,
    fairValue: outcome.value,
    upsidePct,
    signal: signalFor(upsidePct),
    excluded: false,
    inputsNote: outcome.inputs,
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
  const ctx: ModelContext = { data, peers, assumptions, capital, growthDeltaPp };
  const tech = isTechCompany(data);

  const models = MODELS.map((model) =>
    toResult(model, model.evaluate(ctx), data.price, tech && TECH_REFERENCE_MODELS.has(model.id)),
  );

  const weighted = models.filter(
    (m): m is ModelResult & { fairValue: number } => m.fairValue != null && !m.isReference,
  );
  const totalWeight = weighted.reduce((sum, m) => sum + m.baseWeight, 0);
  for (const m of weighted) m.normalizedWeight = m.baseWeight / totalWeight;

  const fairValue = weighted.length ? weighted.reduce((sum, m) => sum + m.fairValue * m.normalizedWeight, 0) : null;
  const upsidePct = fairValue != null && data.price > 0 ? (fairValue - data.price) / data.price : null;

  const eps = data.epsTtm;
  const hasEarnings = isPositive(eps);
  return {
    models,
    consensus: { fairValue, upsidePct, signal: signalFor(upsidePct), includedModels: weighted.map((m) => m.id) },
    capital,
    epsGrowth: hasEarnings ? growthFor("earnings", data, assumptions, growthDeltaPp) : null,
    impliedEpsGrowth:
      hasEarnings && data.hasMarketPrice
        ? impliedGrowth(eps, data.price, assumptions.terminalGrowth, capital.costOfEquity)
        : null,
  };
}
