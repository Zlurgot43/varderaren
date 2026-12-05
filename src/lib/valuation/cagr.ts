import { isPositive } from "@/lib/valuation/assumptions";

/**
 * Compound annual growth rate between the first and last positive values of
 * a series ordered oldest first. Spanning the whole series makes it far less
 * sensitive to one unusual year than a single year-over-year change. Null
 * with fewer than two positive points.
 */
export function computeCagr(series: (number | null | undefined)[]): number | null {
  const first = series.findIndex(isPositive);
  const last = series.findLastIndex(isPositive);
  const start = series[first];
  const end = series[last];
  if (last <= first || !isPositive(start) || !isPositive(end)) return null;

  const cagr = (end / start) ** (1 / (last - first)) - 1;
  return Number.isFinite(cagr) ? cagr : null;
}
