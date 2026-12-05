// The seven valuation models.
//
// A model either produces a fair value per share or says why it can't. It
// never guesses: an excluded model drops out of the consensus and the
// remaining weights are rescaled (see consensus.ts).

import type { CostOfCapital, FinancialData, ModelId, PeerCompany, ValuationAssumptions } from "@/lib/types";
import { clamp, isPositive } from "@/lib/valuation/assumptions";
import { MIN_SPREAD, presentValue } from "@/lib/valuation/dcf";
import { growthFor, type GrowthDriver } from "@/lib/valuation/growth";
import { formatMultiple, formatNumber, formatPlainPercent as pct } from "@/lib/format";

export interface ModelContext {
  data: FinancialData;
  peers: PeerCompany[];
  assumptions: ValuationAssumptions;
  capital: CostOfCapital;
  /** Sensitivity slider, in percentage points. */
  growthDeltaPp: number;
}

export type ModelOutcome = { value: number; inputs: string } | { excluded: string };

export interface ValuationModel {
  id: ModelId;
  label: string;
  baseWeight: number;
  methodology: string;
  evaluate(ctx: ModelContext): ModelOutcome;
}

const growth = (ctx: ModelContext, driver: GrowthDriver) =>
  growthFor(driver, ctx.data, ctx.assumptions, ctx.growthDeltaPp);

/**
 * Growth for the single-stage multiples (P/E, EV/EBITDA, P/B): the average
 * rate along the DCFs' fade path, i.e. the midpoint of near-term and
 * terminal growth. A perpetuity formula fed the near-term rate would assume
 * a temporary spurt lasts forever; fed terminal growth alone it would ignore
 * the growth the DCFs credit. Capped so that (rate − g) ≥ MIN_SPREAD.
 */
function steadyStateGrowth(nearTerm: number, terminal: number, discountRate: number): number {
  return Math.min((nearTerm + terminal) / 2, discountRate - MIN_SPREAD);
}

/**
 * Sanity band for a justified multiple. These formulas explode as (rate − g)
 * approaches zero, and no tuning of the inputs prevents that for every
 * company, so the output is bounded and the clamp is reported.
 */
function boundedMultiple(raw: number, [min, max]: readonly [number, number]): { multiple: number; note: string } {
  const multiple = clamp(raw, min, max);
  return { multiple, note: multiple === raw ? "" : " (begränsat till rimligt intervall)" };
}

type BalanceSheet = { sharesOutstanding: number; totalDebt: number; totalCash: number };

function hasBalanceSheet<T extends FinancialData>(data: T): data is T & BalanceSheet {
  return isPositive(data.sharesOutstanding) && data.totalDebt != null && data.totalCash != null;
}

/** Enterprise value to value per share: subtract debt, add cash, divide by shares. */
function equityPerShare(enterpriseValue: number, data: BalanceSheet): number {
  return (enterpriseValue - data.totalDebt + data.totalCash) / data.sharesOutstanding;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const dcfEps: ValuationModel = {
  id: "dcf_eps",
  label: "DCF (vinst per aktie)",
  baseWeight: 0.2,
  methodology:
    "Diskonterar vinst per aktie över tio år, där tillväxten avtar linjärt mot evig tillväxt, med avkastningskravet på eget kapital.",
  evaluate(ctx) {
    const { data, assumptions, capital } = ctx;
    if (!isPositive(data.epsTtm)) return { excluded: "Vinst per aktie saknas eller är negativ." };
    const g = growth(ctx, "earnings");
    const value = presentValue(data.epsTtm, g.rate, assumptions.terminalGrowth, capital.costOfEquity);
    if (value == null) return { excluded: "Avkastningskravet ligger för nära den eviga tillväxttakten." };
    return {
      value,
      inputs: `Tillväxt ${pct(g.rate)} år 1 (${g.source}), avtar mot ${pct(assumptions.terminalGrowth)}. Avkastningskrav ${pct(capital.costOfEquity)}.`,
    };
  },
};

const dcfFcf: ValuationModel = {
  id: "dcf_fcf",
  label: "DCF (fritt kassaflöde)",
  baseWeight: 0.2,
  methodology:
    "Diskonterar bolagets fria kassaflöde över tio år med WACC till ett bolagsvärde, och drar av nettoskulden för att få aktievärdet.",
  evaluate(ctx) {
    const { data, assumptions, capital } = ctx;
    if (!isPositive(data.fcfTtm) || !hasBalanceSheet(data)) {
      return { excluded: "Fritt kassaflöde, skuld eller kassa saknas för detta bolag." };
    }
    const g = growth(ctx, "fcf");
    const enterpriseValue = presentValue(data.fcfTtm, g.rate, assumptions.terminalGrowth, capital.wacc);
    if (enterpriseValue == null) return { excluded: "WACC ligger för nära den eviga tillväxttakten." };
    const waccNote = capital.equityOnly ? " (förenklad: lika med avkastningskravet, skuld saknas)" : "";
    return {
      value: equityPerShare(enterpriseValue, data),
      inputs: `Tillväxt ${pct(g.rate)} år 1 (${g.source}), avtar mot ${pct(assumptions.terminalGrowth)}. WACC ${pct(capital.wacc)}${waccNote}.`,
    };
  },
};

const PE_BOUNDS = [6, 40] as const;

/**
 * Justified P/E from the Gordon growth model: payout × (1 + g) / (r − g).
 * The payout is the one consistent with g at the company's ROE
 * (1 − g / ROE), not its dividend payout ratio: a company returning cash
 * through buybacks has a low dividend payout but is not reinvesting
 * everything, and the dividend ratio would crush its multiple.
 */
const pe: ValuationModel = {
  id: "pe",
  label: "P/E-värdering",
  baseWeight: 0.15,
  methodology:
    "Motiverat P/E-tal: utdelningsandel × (1 + g) / (avkastningskrav − g). Utdelningsandelen härleds ur ROE och tillväxt, så att återköp räknas som utdelning.",
  evaluate(ctx) {
    const { data, assumptions, capital } = ctx;
    if (!isPositive(data.epsTtm)) return { excluded: "Vinst per aktie saknas eller är negativ." };
    const r = capital.costOfEquity;
    const g = steadyStateGrowth(growth(ctx, "earnings").rate, assumptions.terminalGrowth, r);
    const payout =
      data.roe != null && data.roe > g
        ? clamp(1 - g / data.roe, 0.1, 0.9)
        : data.payoutRatio != null && Number.isFinite(data.payoutRatio)
          ? clamp(data.payoutRatio, 0, 1)
          : 0.3;
    const { multiple, note } = boundedMultiple((payout * (1 + g)) / (r - g), PE_BOUNDS);
    return {
      value: data.epsTtm * multiple,
      inputs: `Motiverat P/E ${formatMultiple(multiple)}${note}: utdelningsandel ${pct(payout, 0)}, tillväxt ${pct(g)}, avkastningskrav ${pct(r)}.`,
    };
  },
};

const EV_EBITDA_BOUNDS = [4, 26] as const;

/**
 * Justified EV/EBITDA: EBITDA is not cash, so it is first converted at the
 * company's own FCF/EBITDA ratio (taxes, capex and working capital), then
 * capitalized as a growing perpetuity: conversion × (1 + g) / (WACC − g).
 */
const evEbitda: ValuationModel = {
  id: "ev_ebitda",
  label: "EV/EBITDA-värdering",
  baseWeight: 0.15,
  methodology:
    "Motiverat EV/EBITDA: andelen av EBITDA som blir fritt kassaflöde × (1 + g) / (WACC − g), applicerat på EBITDA och justerat för nettoskuld.",
  evaluate(ctx) {
    const { data, assumptions, capital } = ctx;
    if (!isPositive(data.ebitdaTtm) || !hasBalanceSheet(data)) {
      return { excluded: "EBITDA, skuld eller kassa saknas för detta bolag." };
    }
    if (data.fcfTtm == null) {
      return { excluded: "Fritt kassaflöde saknas, så andelen av EBITDA som blir kassaflöde går inte att beräkna." };
    }
    const conversion = clamp(data.fcfTtm / data.ebitdaTtm, 0, 1);
    const g = steadyStateGrowth(growth(ctx, "ebitda").rate, assumptions.terminalGrowth, capital.wacc);
    const { multiple, note } = boundedMultiple((conversion * (1 + g)) / (capital.wacc - g), EV_EBITDA_BOUNDS);
    return {
      value: equityPerShare(data.ebitdaTtm * multiple, data),
      inputs: `Motiverat EV/EBITDA ${formatMultiple(multiple)}${note}: kassaflödeskonvertering ${pct(conversion, 0)}, tillväxt ${pct(g)}, WACC ${pct(capital.wacc)}.`,
    };
  },
};

/** Below three peers a median is just one or two other companies' multiples. */
const MIN_PEERS = 3;

/**
 * Median P/E and EV/EBITDA of the AI-selected peers, applied to the
 * company's own earnings and EBITDA. The multiples are currency-free, so
 * peers may trade in another currency. P/S ignores differences in margins,
 * so it is only the fallback for a company without positive earnings.
 */
const relative: ValuationModel = {
  id: "relative",
  label: "Relativvärdering",
  baseWeight: 0.2,
  methodology:
    "Jämförelsebolagens medianmultiplar (P/E och EV/EBITDA, eller P/S för olönsamma bolag) applicerade på bolagets egna nyckeltal.",
  evaluate({ data, peers }) {
    const resolved = peers.filter((p) => p.resolved);
    if (resolved.length < MIN_PEERS) {
      return { excluded: `Färre än ${MIN_PEERS} jämförelsebolag kunde prissättas, vilket är för få för en tillförlitlig median.` };
    }

    const medianOf = (pick: (p: PeerCompany) => number | null | undefined) => {
      const values = resolved.map(pick).filter(isPositive);
      return values.length >= MIN_PEERS ? median(values) : null;
    };

    const implied: { value: number; label: string }[] = [];
    const peMedian = medianOf((p) => p.pe);
    if (peMedian != null && isPositive(data.epsTtm)) {
      implied.push({ value: peMedian * data.epsTtm, label: `P/E ${formatMultiple(peMedian)}` });
    }
    const evEbitdaMedian = medianOf((p) => p.evEbitda);
    if (evEbitdaMedian != null && isPositive(data.ebitdaTtm) && hasBalanceSheet(data)) {
      implied.push({ value: equityPerShare(evEbitdaMedian * data.ebitdaTtm, data), label: `EV/EBITDA ${formatMultiple(evEbitdaMedian)}` });
    }
    const psMedian = medianOf((p) => p.ps);
    if (!implied.length && psMedian != null && isPositive(data.revenuePerShare)) {
      implied.push({ value: psMedian * data.revenuePerShare, label: `P/S ${formatMultiple(psMedian)}` });
    }

    if (!implied.length) return { excluded: "Jämförelsebolagens data räckte inte till någon multipel." };
    return {
      value: implied.reduce((sum, m) => sum + m.value, 0) / implied.length,
      inputs: `${resolved.length} jämförelsebolag, medianmultiplar ${implied.map((m) => m.label).join(", ")}.`,
    };
  },
};

const PB_BOUNDS = [0.5, 15] as const;

/** Justified P/B: (ROE − g) / (r − g). Book value compounds through retained earnings, so g follows earnings growth. */
const pb: ValuationModel = {
  id: "pb",
  label: "P/B-värdering",
  baseWeight: 0.05,
  methodology: "Motiverat P/B-tal: (ROE − g) / (avkastningskrav − g), applicerat på eget kapital per aktie.",
  evaluate(ctx) {
    const { data, assumptions, capital } = ctx;
    if (!isPositive(data.bookValuePerShare) || data.roe == null) {
      return { excluded: "Eget kapital per aktie eller ROE saknas." };
    }
    const r = capital.costOfEquity;
    const g = steadyStateGrowth(growth(ctx, "earnings").rate, assumptions.terminalGrowth, r);
    if (data.roe <= g) return { excluded: "ROE är inte högre än tillväxten, så formeln ger inget meningsfullt P/B." };
    const { multiple, note } = boundedMultiple((data.roe - g) / (r - g), PB_BOUNDS);
    return {
      value: data.bookValuePerShare * multiple,
      inputs: `Motiverat P/B ${formatMultiple(multiple, 2)}${note}: ROE ${pct(data.roe)}, tillväxt ${pct(g)}, avkastningskrav ${pct(r)}.`,
    };
  },
};

/**
 * Benjamin Graham's revised formula, V = EPS × (8.5 + 2g) × 4.4 / Y, with g
 * and Y in whole percent. Y is the AAA corporate bond yield, approximated as
 * the risk-free rate plus an AAA spread. Growth is capped at 25 % so a single
 * extreme estimate can't dominate.
 */
const graham: ValuationModel = {
  id: "graham",
  label: "Graham-formeln",
  baseWeight: 0.05,
  methodology: "Benjamin Grahams reviderade formel: V = vinst per aktie × (8,5 + 2g) × 4,4 / Y.",
  evaluate(ctx) {
    const { data, assumptions } = ctx;
    if (!isPositive(data.epsTtm)) return { excluded: "Vinst per aktie saknas eller är negativ." };
    const g = growth(ctx, "earnings");
    const gPct = clamp(g.rate * 100, 0, 25);
    const yPct = (assumptions.riskFreeRate + assumptions.aaaSpread) * 100;
    return {
      value: (data.epsTtm * (8.5 + 2 * gPct) * 4.4) / yPct,
      inputs: `g = ${formatNumber(gPct)} (${g.source}), Y = ${formatNumber(yPct)} (riskfri ränta + AAA-spread).`,
    };
  },
};

export const MODELS: readonly ValuationModel[] = [dcfEps, dcfFcf, pe, evEbitda, relative, pb, graham];
