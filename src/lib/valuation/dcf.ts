// Discounted cash flow, shared by the two DCF models, the reverse DCF, the
// single-stage multiples and the chart projections, so all of them describe
// the same growth path.

import { clamp } from "@/lib/valuation/assumptions";

/** Explicit forecast horizon, long enough for any growth spurt to fade before the terminal value. */
export const FORECAST_YEARS = 10;

/** Smallest allowed gap between a discount rate and a perpetual growth rate. */
export const MIN_SPREAD = 0.01;

/** Yearly payout as a share of earnings: from raising one year's earnings in new capital to paying out two. */
export const PAYOUT_BOUNDS = [-1, 2] as const;

/**
 * Half-life, in years, of growth above the terminal rate. High growth
 * reverts quickly: Chan, Karceski & Lakonishok (2003) find no persistence in
 * long-term earnings growth beyond chance, and analysts' forecasts are too
 * optimistic. Here the excess over terminal growth halves every two years.
 */
export const EXCESS_GROWTH_HALF_LIFE = 2;
const DECAY = 0.5 ** (1 / EXCESS_GROWTH_HALF_LIFE);

/** Year-by-year growth: `nearTerm` in year 1, its excess over `terminal` then decaying geometrically. */
export function growthPath(nearTerm: number, terminal: number, years = FORECAST_YEARS): number[] {
  return Array.from({ length: years }, (_, i) => terminal + (nearTerm - terminal) * DECAY ** i);
}

/** The average rate along the path: what a single-stage formula should use to agree with the DCF. */
export function averageGrowth(nearTerm: number, terminal: number): number {
  const path = growthPath(nearTerm, terminal);
  return path.reduce((sum, g) => sum + g, 0) / path.length;
}

/** The path expressed as one compound annual rate over the forecast horizon. */
export function compoundGrowth(nearTerm: number, terminal: number): number {
  const total = growthPath(nearTerm, terminal).reduce((value, g) => value * (1 + g), 1);
  return total ** (1 / FORECAST_YEARS) - 1;
}

/**
 * Present value of a stream that starts at `base`, grows along `growthPath`
 * and then at `terminal` forever (Gordon growth terminal value).
 *
 * Growth isn't free. With `returnOnReinvestment` the stream is earnings, of
 * which a company earning that return must retain g / return each year to
 * grow g the year after; only the rest, 1 − g / return, can be paid out and
 * is discounted. Growth faster than the return needs new capital (a negative
 * payout) and shrinking releases capital (a payout above 100 %). This is the
 * value driver formula (Koller et al., Valuation) applied year by year, and
 * it makes growth add value only when the return exceeds the discount rate.
 * Leave it out for a stream that is already after reinvestment, such as free
 * cash flow.
 *
 * The payout is bounded to PAYOUT_BOUNDS: with a near-zero return, g / return
 * explodes and would have a shrinking company pay out decades of earnings.
 *
 * Null when the discount rate doesn't exceed terminal growth by MIN_SPREAD.
 */
export function presentValue(
  base: number,
  nearTerm: number,
  terminal: number,
  discountRate: number,
  returnOnReinvestment?: number,
): number | null {
  if (discountRate - terminal < MIN_SPREAD) return null;
  const payout = (nextGrowth: number) =>
    returnOnReinvestment == null ? 1 : clamp(1 - nextGrowth / returnOnReinvestment, ...PAYOUT_BOUNDS);

  const path = growthPath(nearTerm, terminal);
  let earnings = base;
  let pv = 0;
  path.forEach((growth, i) => {
    earnings *= 1 + growth;
    // This year's retained earnings fund next year's growth.
    pv += (earnings * payout(path[i + 1] ?? terminal)) / (1 + discountRate) ** (i + 1);
  });
  const terminalValue = (earnings * (1 + terminal) * payout(terminal)) / (discountRate - terminal);
  return pv + terminalValue / (1 + discountRate) ** FORECAST_YEARS;
}

/**
 * Reverse DCF: the near-term growth at which `presentValue` equals `target`
 * (typically the share price). Solved by bisection, since the value rises
 * monotonically with growth whenever growth creates value. With a return on
 * reinvestment at or below the discount rate it doesn't, no growth rate can
 * explain the price, and the result is null; likewise when no rate between
 * −50 % and +100 % reaches the target.
 */
export function impliedGrowth(
  base: number,
  target: number,
  terminal: number,
  discountRate: number,
  returnOnReinvestment?: number,
): number | null {
  if (discountRate - terminal < MIN_SPREAD) return null;
  if (returnOnReinvestment != null && returnOnReinvestment <= discountRate) return null;
  const gap = (growth: number) =>
    (presentValue(base, growth, terminal, discountRate, returnOnReinvestment) ?? Number.NaN) - target;

  let low = -0.5;
  let high = 1;
  if (gap(low) > 0 || gap(high) < 0) return null;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (gap(mid) < 0) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}
