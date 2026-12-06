// Capital-market assumptions and the cost of capital.
//
// The risk-free rate is fetched live (providers/rates.ts) and the values
// below are only its fallback. The other inputs are sourced constants. All
// of them travel with the result to the UI, so a reader can see exactly what
// a valuation assumed.

import type { CostOfCapital, FinancialData, Market, ValuationAssumptions } from "@/lib/types";

export const MARKET_DEFAULTS: Record<Market, ValuationAssumptions> = {
  US: {
    market: "US",
    riskFreeRate: 0.054,
    riskFreeSource: "schablon (20-årig amerikansk statsobligation, dec 2026)",
    // Kroll pairs its recommended ERP with the 20-year Treasury yield.
    equityRiskPremium: 0.05,
    equityRiskPremiumSource: "Kroll, rekommendation sep 2026",
    terminalGrowth: 0.025,
    debtSpread: 0.015,
    aaaSpread: 0.006,
    statutoryTaxRate: 0.21,
  },
  SE: {
    market: "SE",
    riskFreeRate: 0.03,
    riskFreeSource: "schablon (10-årig svensk statsobligation, dec 2026)",
    equityRiskPremium: 0.057,
    equityRiskPremiumSource: "PwC Riskpremiestudien 2026",
    terminalGrowth: 0.02,
    debtSpread: 0.015,
    aaaSpread: 0.006,
    statutoryTaxRate: 0.206,
  },
};

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function isPositive(value: number | null | undefined): value is number {
  return value != null && Number.isFinite(value) && value > 0;
}

/** CAPM: risk-free rate + beta × equity risk premium. A missing beta counts as the market average (1.0). */
export function costOfEquity(assumptions: ValuationAssumptions, beta: number | undefined): number {
  const b = beta != null && Number.isFinite(beta) ? beta : 1;
  return assumptions.riskFreeRate + b * assumptions.equityRiskPremium;
}

/** The company's own effective tax rate where reported (bounded to 0–50 %), otherwise the statutory rate. */
export function taxRate(data: FinancialData, assumptions: ValuationAssumptions): number {
  return data.effectiveTaxRate != null ? clamp(data.effectiveTaxRate, 0, 0.5) : assumptions.statutoryTaxRate;
}

/** Floor for a discount rate shifted down by the sensitivity slider. */
const MIN_RATE = 0.001;

/**
 * Cost of equity and WACC. Debt is weighted at book value against market
 * capitalization; without both, the WACC falls back to the cost of equity
 * (flagged by `equityOnly`). `discountDeltaPp` is the sensitivity slider and
 * shifts both rates by the same number of percentage points.
 */
export function costOfCapital(data: FinancialData, assumptions: ValuationAssumptions, discountDeltaPp = 0): CostOfCapital {
  const shift = discountDeltaPp / 100;
  const ke = costOfEquity(assumptions, data.beta);
  const { totalDebt, marketCap } = data;

  let wacc = ke;
  let equityOnly = true;
  if (totalDebt != null && isPositive(marketCap)) {
    const debt = Math.max(totalDebt, 0);
    const kdAfterTax = (assumptions.riskFreeRate + assumptions.debtSpread) * (1 - taxRate(data, assumptions));
    wacc = (marketCap * ke + debt * kdAfterTax) / (marketCap + debt);
    equityOnly = false;
  }

  return {
    costOfEquity: Math.max(MIN_RATE, ke + shift),
    wacc: Math.max(MIN_RATE, wacc + shift),
    equityOnly,
  };
}
