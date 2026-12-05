// Chart series: reported history plus a projection that follows the exact
// growth path the DCF models use, so the dashed line shows the models' own
// assumption rather than a separate trend.

import type { FinancialData, ValuationAssumptions, YearlyFinancials } from "@/lib/types";
import { growthPath } from "@/lib/valuation/dcf";
import { growthFor, type GrowthDriver } from "@/lib/valuation/growth";

export interface ChartPoint {
  year: string;
  value: number;
}

export interface ChartSeriesData {
  historical: ChartPoint[];
  /** Starts with the last historical point, so the two lines join without a gap. */
  projected: ChartPoint[];
  growth: number;
  growthSource: string;
}

const PROJECTION_YEARS = 5;

const FIELD: Record<GrowthDriver, keyof YearlyFinancials> = {
  revenue: "revenue",
  earnings: "eps",
  ebitda: "ebitda",
  fcf: "fcf",
};

export function buildSeries(
  data: FinancialData,
  assumptions: ValuationAssumptions,
  driver: GrowthDriver,
  growthDeltaPp = 0,
): ChartSeriesData | null {
  const field = FIELD[driver];
  const historical = (data.history ?? [])
    .map((year) => ({ year: year.fiscalYear, value: year[field] as number | undefined }))
    .filter((p): p is ChartPoint => p.value != null && Number.isFinite(p.value));
  if (historical.length < 2) return null;

  const growth = growthFor(driver, data, assumptions, growthDeltaPp);
  const last = historical[historical.length - 1];
  const projected: ChartPoint[] = [last];
  const lastYear = parseInt(last.year, 10);
  if (Number.isFinite(lastYear)) {
    let value = last.value;
    growthPath(growth.rate, assumptions.terminalGrowth, PROJECTION_YEARS).forEach((g, i) => {
      value *= 1 + g;
      projected.push({ year: String(lastYear + i + 1), value });
    });
  }

  return { historical, projected, growth: growth.rate, growthSource: growth.source };
}

/**
 * Round axis ticks ("nice numbers": steps of 1, 2 or 5 × 10^n) covering
 * [min, max] in roughly `count` steps.
 */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!(max > min)) return [min];
  const rough = (max - min) / count;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * magnitude).find((s) => s >= rough) ?? 10 * magnitude;
  const ticks: number[] = [];
  for (let t = Math.floor(min / step) * step; t <= max + step * 1e-9; t += step) {
    ticks.push(Number(t.toPrecision(12)));
  }
  if (ticks[ticks.length - 1] < max) ticks.push(Number((ticks[ticks.length - 1] + step).toPrecision(12)));
  return ticks;
}
