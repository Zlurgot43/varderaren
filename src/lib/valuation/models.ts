// The seven valuation models.
//
// A model either produces a fair value per share or says why it can't. It
// never guesses: an excluded model drops out of the consensus and the
// remaining weights are rescaled. How much each model weighs depends on the
// kind of company and is decided in consensus.ts.

import type { CostOfCapital, FinancialData, ModelId, PeerCompany, ValuationAssumptions } from "@/lib/types";
import { clamp, isPositive, taxRate } from "@/lib/valuation/assumptions";
import { MIN_SPREAD, averageGrowth, growthPath, presentValue } from "@/lib/valuation/dcf";
import { growthFor, type GrowthDriver } from "@/lib/valuation/growth";
import { formatMultiple, formatNumber, formatPlainPercent as pct } from "@/lib/format";

export interface ModelContext {
  data: FinancialData;
  peers: PeerCompany[];
  assumptions: ValuationAssumptions;
  capital: CostOfCapital;
  /** Sensitivity slider, in percentage points. */
  growthDeltaPp: number;
  /**
   * Set when the assets are carried at fair value: the return they are
   * expected to earn, which is the base-case cost of equity.
   */
  fairValueReturn?: number;
}

export type ModelOutcome =
  | {
      value: number;
      /** The assumptions behind the value, in one sentence. */
      inputs: string;
      /** The calculation with the actual numbers filled in, one step per line. */
      calculation: string[];
    }
  | { excluded: string };

export interface ValuationModel {
  id: ModelId;
  label: string;
  methodology: string;
  evaluate(ctx: ModelContext): ModelOutcome;
}

const growth = (ctx: ModelContext, driver: GrowthDriver) =>
  growthFor(driver, ctx.data, ctx.assumptions, ctx.growthDeltaPp);

const num = (value: number, digits = 2) => formatNumber(value, digits);

/**
 * Growth for the single-stage multiples (P/E, EV/EBITDA, P/B): the average
 * rate along the DCFs' growth path. A perpetuity formula fed the near-term
 * rate would assume a temporary spurt lasts forever; fed terminal growth
 * alone it would ignore the growth the DCFs credit. Capped so that
 * (rate − g) ≥ MIN_SPREAD.
 */
function steadyStateGrowth(nearTerm: number, terminal: number, discountRate: number): number {
  return Math.min(averageGrowth(nearTerm, terminal), discountRate - MIN_SPREAD);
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

function bridgeStep(enterpriseValue: number, data: BalanceSheet): string {
  const perShare = equityPerShare(enterpriseValue, data);
  return `Per aktie = (bolagsvärde ${formatCompactMoney(enterpriseValue)} − skuld ${formatCompactMoney(data.totalDebt)} + kassa ${formatCompactMoney(data.totalCash)}) / ${formatCompactMoney(data.sharesOutstanding, "")} aktier = ${num(perShare)}`;
}

function formatCompactMoney(value: number, unit = ""): string {
  const abs = Math.abs(value);
  const scaled = abs >= 1e9 ? `${num(value / 1e9, 1)} md` : abs >= 1e6 ? `${num(value / 1e6, 1)} mn` : num(value, 0);
  return unit ? `${scaled} ${unit}` : scaled;
}

/**
 * Free cash flow to the firm. Reported free cash flow is operating cash
 * flow minus capex, and operating cash flow is already after interest, so
 * after-tax interest is added back before discounting at WACC; otherwise
 * the cost of debt would be counted twice, once in the cash flow and again
 * when net debt is subtracted from the enterprise value.
 */
function freeCashFlowToFirm(data: FinancialData, assumptions: ValuationAssumptions) {
  const tax = taxRate(data, assumptions);
  const interestAfterTax = (data.interestExpense ?? 0) * (1 - tax);
  return { fcff: (data.fcfTtm ?? 0) + interestAfterTax, interestAfterTax, tax };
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
  methodology:
    "Diskonterar den del av vinsten som kan delas ut efter de investeringar tillväxten kräver, över tio år och därefter evigt, med avkastningskravet på eget kapital.",
  evaluate(ctx) {
    const { data, assumptions, capital } = ctx;
    if (!isPositive(data.epsTtm)) return { excluded: "Vinst per aktie saknas eller är negativ." };
    const g = growth(ctx, "earnings");
    const terminal = assumptions.terminalGrowth;
    // ROE is the return on reinvested earnings; without a positive ROE, no reinvestment is deducted.
    const roe = isPositive(data.roe) ? data.roe : undefined;
    const value = presentValue(data.epsTtm, g.rate, terminal, capital.costOfEquity, roe);
    if (value == null) return { excluded: "Avkastningskravet ligger för nära den eviga tillväxttakten." };
    if (value <= 0) return { excluded: "Tillväxten kräver mer nytt kapital än vinsten räcker till vid nuvarande ROE." };

    const path = growthPath(g.rate, terminal);
    const reinvestment =
      roe != null
        ? `återinvesteras ${pct(path[1] / roe, 0)} av vinsten år 1 och ${pct(terminal / roe, 0)} på sikt (tillväxt / ROE ${pct(roe)})`
        : "ROE saknas, så ingen återinvestering dras av";
    return {
      value,
      inputs: `Tillväxt ${pct(g.rate)} år 1 (${g.source}), avtar mot ${pct(terminal)}; ${reinvestment}. Avkastningskrav ${pct(capital.costOfEquity)}.`,
      calculation: [
        `Vinst per aktie i dag: ${num(data.epsTtm)}`,
        `Tillväxt år 1–10: ${path.map((p) => pct(p)).join(", ")}, därefter ${pct(terminal)} per år`,
        roe != null
          ? `Utdelningsbar vinst varje år = vinst × (1 − nästa års tillväxt / ROE ${pct(roe)})`
          : "Utdelningsbar vinst = hela vinsten (ROE saknas)",
        `Nuvärde med avkastningskrav ${pct(capital.costOfEquity)}: ${num(value)}`,
      ],
    };
  },
};

const dcfFcf: ValuationModel = {
  id: "dcf_fcf",
  label: "DCF (fritt kassaflöde)",
  methodology:
    "Diskonterar fritt kassaflöde till hela bolaget över tio år med WACC till ett bolagsvärde, och drar av nettoskulden för att få aktievärdet.",
  evaluate(ctx) {
    const { data, assumptions, capital } = ctx;
    if (!isPositive(data.fcfTtm) || !hasBalanceSheet(data)) {
      return { excluded: "Fritt kassaflöde, skuld eller kassa saknas för detta bolag." };
    }
    const { fcff, interestAfterTax } = freeCashFlowToFirm(data, assumptions);
    const g = growth(ctx, "fcf");
    const enterpriseValue = presentValue(fcff, g.rate, assumptions.terminalGrowth, capital.wacc);
    if (enterpriseValue == null) return { excluded: "WACC ligger för nära den eviga tillväxttakten." };
    const waccNote = capital.equityOnly ? " (förenklad: lika med avkastningskravet, skuld saknas)" : "";
    const interestNote =
      data.interestExpense != null ? "fritt kassaflöde plus räntekostnad efter skatt" : "fritt kassaflöde (räntekostnad saknas)";
    return {
      value: equityPerShare(enterpriseValue, data),
      inputs: `Kassaflöde till hela bolaget: ${interestNote}. Tillväxt ${pct(g.rate)} år 1 (${g.source}), avtar mot ${pct(assumptions.terminalGrowth)}. WACC ${pct(capital.wacc)}${waccNote}.`,
      calculation: [
        `Fritt kassaflöde till bolaget = ${formatCompactMoney(data.fcfTtm)} + räntekostnad efter skatt ${formatCompactMoney(interestAfterTax)} = ${formatCompactMoney(fcff)}`,
        `Nuvärde över tio år och evigt med WACC ${pct(capital.wacc)}: bolagsvärde ${formatCompactMoney(enterpriseValue)}`,
        bridgeStep(enterpriseValue, data),
      ],
    };
  },
};

const PE_BOUNDS = [6, 40] as const;

/**
 * Justified P/E from the Gordon growth model: payout × (1 + g) / (r − g).
 * The payout is the one consistent with g at the company's ROE
 * (1 − g / ROE), the same reinvestment the EPS DCF deducts, rather than the
 * dividend payout ratio: a company returning cash through buybacks has a
 * low dividend payout but is not reinvesting everything.
 */
const pe: ValuationModel = {
  id: "pe",
  label: "P/E-värdering",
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
    const raw = (payout * (1 + g)) / (r - g);
    const { multiple, note } = boundedMultiple(raw, PE_BOUNDS);
    return {
      value: data.epsTtm * multiple,
      inputs: `Motiverat P/E ${formatMultiple(multiple)}${note}: utdelningsandel ${pct(payout, 0)}, tillväxt ${pct(g)}, avkastningskrav ${pct(r)}.`,
      calculation: [
        `Tillväxt i formeln: ${pct(g)} (snittet längs DCF:ens tillväxtbana)`,
        `P/E = ${num(payout)} × (1 + ${pct(g)}) / (${pct(r)} − ${pct(g)}) = ${formatMultiple(raw)}${note}`,
        `Värde = ${num(data.epsTtm)} × ${formatMultiple(multiple)} = ${num(data.epsTtm * multiple)}`,
      ],
    };
  },
};

const EV_EBITDA_BOUNDS = [4, 26] as const;

/**
 * Justified EV/EBITDA: EBITDA is not cash, so it is first converted at the
 * company's own ratio of free cash flow to the firm over EBITDA (taxes,
 * capex and working capital), then capitalized as a growing perpetuity:
 * conversion × (1 + g) / (WACC − g).
 */
const evEbitda: ValuationModel = {
  id: "ev_ebitda",
  label: "EV/EBITDA-värdering",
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
    const { fcff } = freeCashFlowToFirm(data, assumptions);
    const conversion = clamp(fcff / data.ebitdaTtm, 0, 1);
    const g = steadyStateGrowth(growth(ctx, "ebitda").rate, assumptions.terminalGrowth, capital.wacc);
    const raw = (conversion * (1 + g)) / (capital.wacc - g);
    const { multiple, note } = boundedMultiple(raw, EV_EBITDA_BOUNDS);
    const enterpriseValue = data.ebitdaTtm * multiple;
    return {
      value: equityPerShare(enterpriseValue, data),
      inputs: `Motiverat EV/EBITDA ${formatMultiple(multiple)}${note}: kassaflödeskonvertering ${pct(conversion, 0)}, tillväxt ${pct(g)}, WACC ${pct(capital.wacc)}.`,
      calculation: [
        `Kassaflödeskonvertering = fritt kassaflöde till bolaget / EBITDA = ${formatCompactMoney(fcff)} / ${formatCompactMoney(data.ebitdaTtm)} = ${pct(conversion, 0)}`,
        `EV/EBITDA = ${num(conversion)} × (1 + ${pct(g)}) / (${pct(capital.wacc)} − ${pct(g)}) = ${formatMultiple(raw)}${note}`,
        `Bolagsvärde = EBITDA ${formatCompactMoney(data.ebitdaTtm)} × ${formatMultiple(multiple)} = ${formatCompactMoney(enterpriseValue)}`,
        bridgeStep(enterpriseValue, data),
      ],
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

    const implied: { value: number; label: string; step: string }[] = [];
    const peMedian = medianOf((p) => p.pe);
    if (peMedian != null && isPositive(data.epsTtm)) {
      const value = peMedian * data.epsTtm;
      implied.push({ value, label: `P/E ${formatMultiple(peMedian)}`, step: `P/E ${formatMultiple(peMedian)} × vinst per aktie ${num(data.epsTtm)} = ${num(value)}` });
    }
    const evEbitdaMedian = medianOf((p) => p.evEbitda);
    if (evEbitdaMedian != null && isPositive(data.ebitdaTtm) && hasBalanceSheet(data)) {
      const value = equityPerShare(evEbitdaMedian * data.ebitdaTtm, data);
      implied.push({ value, label: `EV/EBITDA ${formatMultiple(evEbitdaMedian)}`, step: `EV/EBITDA ${formatMultiple(evEbitdaMedian)} × EBITDA, minus nettoskuld, per aktie = ${num(value)}` });
    }
    const psMedian = medianOf((p) => p.ps);
    if (!implied.length && psMedian != null && isPositive(data.revenuePerShare)) {
      const value = psMedian * data.revenuePerShare;
      implied.push({ value, label: `P/S ${formatMultiple(psMedian)}`, step: `P/S ${formatMultiple(psMedian)} × omsättning per aktie ${num(data.revenuePerShare)} = ${num(value)}` });
    }

    if (!implied.length) return { excluded: "Jämförelsebolagens data räckte inte till någon multipel." };
    const value = implied.reduce((sum, m) => sum + m.value, 0) / implied.length;
    return {
      value,
      inputs: `${resolved.length} jämförelsebolag, medianmultiplar ${implied.map((m) => m.label).join(", ")}.`,
      calculation: [...implied.map((m) => m.step), ...(implied.length > 1 ? [`Snitt: ${num(value)}`] : [])],
    };
  },
};

const PB_BOUNDS = [0.5, 15] as const;

/**
 * P/B when the assets are carried at fair value. They are then expected to
 * earn what the market requires of them, so there is no residual income to
 * capitalize, and book value is the value: P/B is 1 in the base case and
 * moves only when the required return does. Growth is the terminal rate,
 * as the reported profit is mostly value changes.
 */
function pbAtFairValue(ctx: ModelContext, expectedReturn: number): ModelOutcome {
  const { data, assumptions, capital } = ctx;
  if (!isPositive(data.bookValuePerShare)) return { excluded: "Eget kapital per aktie saknas." };
  const r = capital.costOfEquity;
  const g = assumptions.terminalGrowth;
  if (r - g < MIN_SPREAD) return { excluded: "Avkastningskravet ligger för nära den eviga tillväxttakten." };
  const raw = (expectedReturn - g) / (r - g);
  const { multiple, note } = boundedMultiple(raw, PB_BOUNDS);
  const value = data.bookValuePerShare * multiple;
  return {
    value,
    inputs: `Motiverat P/B ${formatMultiple(multiple, 2)}${note}: tillgångarna redovisas till verkligt värde och förväntas avkasta basscenariots avkastningskrav ${pct(expectedReturn)}. Avkastningskrav ${pct(r)}, evig tillväxt ${pct(g)}.`,
    calculation: [
      `Förväntad avkastning på eget kapital = basscenariots avkastningskrav ${pct(expectedReturn)}, eftersom tillgångarna redovisas till verkligt värde`,
      `P/B = (${pct(expectedReturn)} − ${pct(g)}) / (${pct(r)} − ${pct(g)}) = ${formatMultiple(raw, 2)}${note}`,
      `Värde = eget kapital per aktie ${num(data.bookValuePerShare)} × ${formatMultiple(multiple, 2)} = ${num(value)}`,
    ],
  };
}

/** Justified P/B: (ROE − g) / (r − g). Book value compounds through retained earnings, so g follows earnings growth. */
const pb: ValuationModel = {
  id: "pb",
  label: "P/B-värdering",
  methodology: "Motiverat P/B-tal: (ROE − g) / (avkastningskrav − g), applicerat på eget kapital per aktie.",
  evaluate(ctx) {
    const { data, assumptions, capital } = ctx;
    if (ctx.fairValueReturn != null) return pbAtFairValue(ctx, ctx.fairValueReturn);
    if (!isPositive(data.bookValuePerShare) || data.roe == null) {
      return { excluded: "Eget kapital per aktie eller ROE saknas." };
    }
    const r = capital.costOfEquity;
    const g = steadyStateGrowth(growth(ctx, "earnings").rate, assumptions.terminalGrowth, r);
    if (data.roe <= g) return { excluded: "ROE är inte högre än tillväxten, så formeln ger inget meningsfullt P/B." };
    const raw = (data.roe - g) / (r - g);
    const { multiple, note } = boundedMultiple(raw, PB_BOUNDS);
    return {
      value: data.bookValuePerShare * multiple,
      inputs: `Motiverat P/B ${formatMultiple(multiple, 2)}${note}: ROE ${pct(data.roe)}, tillväxt ${pct(g)}, avkastningskrav ${pct(r)}.`,
      calculation: [
        `P/B = (${pct(data.roe)} − ${pct(g)}) / (${pct(r)} − ${pct(g)}) = ${formatMultiple(raw, 2)}${note}`,
        `Värde = eget kapital per aktie ${num(data.bookValuePerShare)} × ${formatMultiple(multiple, 2)} = ${num(data.bookValuePerShare * multiple)}`,
      ],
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
  methodology: "Benjamin Grahams reviderade formel: V = vinst per aktie × (8,5 + 2g) × 4,4 / Y.",
  evaluate(ctx) {
    const { data, assumptions } = ctx;
    if (!isPositive(data.epsTtm)) return { excluded: "Vinst per aktie saknas eller är negativ." };
    const g = growth(ctx, "earnings");
    const gPct = clamp(g.rate * 100, 0, 25);
    const yPct = (assumptions.riskFreeRate + assumptions.aaaSpread) * 100;
    const value = (data.epsTtm * (8.5 + 2 * gPct) * 4.4) / yPct;
    return {
      value,
      inputs: `g = ${formatNumber(gPct)} (${g.source}), Y = ${formatNumber(yPct)} (riskfri ränta + AAA-spread).`,
      calculation: [`V = ${num(data.epsTtm)} × (8,5 + 2 × ${num(gPct, 1)}) × 4,4 / ${num(yPct, 1)} = ${num(value)}`],
    };
  },
};

export const MODELS: readonly ValuationModel[] = [dcfEps, dcfFcf, pe, evEbitda, relative, pb, graham];
