// Discounted cash flow with a linear growth fade, shared by the two DCF
// models, the reverse DCF and the chart projections, so all of them describe
// the same growth path.

/** Explicit forecast horizon. Ten years lets a fast grower converge to steady state before the terminal value takes over. */
export const FORECAST_YEARS = 10;

/** Smallest allowed gap between a discount rate and a perpetual growth rate. */
export const MIN_SPREAD = 0.01;

/**
 * Year-by-year growth: `nearTerm` in year 1, fading linearly to `terminal`
 * in the final forecast year. `years` returns only the first part of that
 * same path (used by the charts).
 */
export function growthPath(nearTerm: number, terminal: number, years = FORECAST_YEARS): number[] {
  return Array.from({ length: years }, (_, i) => nearTerm + ((terminal - nearTerm) * i) / (FORECAST_YEARS - 1));
}

/**
 * Present value of a stream starting at `base` (e.g. EPS or free cash
 * flow), growing along `growthPath` and then at `terminal` forever (Gordon
 * growth terminal value). Null when the discount rate doesn't exceed
 * terminal growth by at least MIN_SPREAD.
 */
export function presentValue(base: number, nearTerm: number, terminal: number, discountRate: number): number | null {
  if (discountRate - terminal < MIN_SPREAD) return null;

  let value = base;
  let pv = 0;
  growthPath(nearTerm, terminal).forEach((growth, i) => {
    value *= 1 + growth;
    pv += value / (1 + discountRate) ** (i + 1);
  });
  const terminalValue = (value * (1 + terminal)) / (discountRate - terminal);
  return pv + terminalValue / (1 + discountRate) ** FORECAST_YEARS;
}

/**
 * Reverse DCF: the near-term growth rate at which `presentValue` equals
 * `target` (typically the share price). Solved by bisection, since the
 * value rises monotonically with growth. Null when no rate between −50 %
 * and +100 % reaches the target.
 */
export function impliedGrowth(base: number, target: number, terminal: number, discountRate: number): number | null {
  if (discountRate - terminal < MIN_SPREAD) return null;
  const gap = (growth: number) => (presentValue(base, growth, terminal, discountRate) ?? Number.NaN) - target;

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
