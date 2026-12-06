import { describe, expect, it } from "vitest";
import {
  EXCESS_GROWTH_HALF_LIFE,
  FORECAST_YEARS,
  averageGrowth,
  compoundGrowth,
  growthPath,
  impliedGrowth,
  presentValue,
} from "@/lib/valuation/dcf";

describe("growthPath", () => {
  it("starts at the near-term rate and halves the excess over terminal growth every half-life", () => {
    const path = growthPath(0.12, 0.02);
    expect(path).toHaveLength(FORECAST_YEARS);
    expect(path[0]).toBeCloseTo(0.12);
    expect(path[EXCESS_GROWTH_HALF_LIFE] - 0.02).toBeCloseTo((0.12 - 0.02) / 2);
    expect(path[FORECAST_YEARS - 1]).toBeLessThan(0.03);
  });

  it("returns the start of the same path when truncated", () => {
    expect(growthPath(0.12, 0.02, 3)).toEqual(growthPath(0.12, 0.02).slice(0, 3));
  });

  it("summarizes a constant path as that constant", () => {
    expect(averageGrowth(0.03, 0.03)).toBeCloseTo(0.03);
    expect(compoundGrowth(0.03, 0.03)).toBeCloseTo(0.03);
  });
});

describe("presentValue", () => {
  it("reduces to the Gordon growth formula when growth is constant", () => {
    // base × (1 + g) / (r − g) = 1.02 / 0.06
    expect(presentValue(1, 0.02, 0.02, 0.08)).toBeCloseTo(17, 8);
  });

  it("pays out only what growth doesn't need to retain", () => {
    // Constant 2 % growth at ROE 20 % retains 10 %: 1.02 × 0.9 / 0.06
    expect(presentValue(1, 0.02, 0.02, 0.08, 0.2)).toBeCloseTo(15.3, 8);
  });

  it("gains nothing from growth when the return on reinvestment equals the discount rate", () => {
    // Retained earnings then earn exactly what investors require, so value = next year's earnings / r.
    for (const nearTerm of [0.02, 0.08, 0.2]) {
      const nextYear = 5 * (1 + nearTerm);
      expect(presentValue(5, nearTerm, 0.02, 0.09, 0.09)).toBeCloseTo(nextYear / 0.09, 6);
    }
  });

  it("is worth more with higher growth and less with a higher discount rate", () => {
    const base = presentValue(10, 0.1, 0.02, 0.09, 0.25)!;
    expect(presentValue(10, 0.12, 0.02, 0.09, 0.25)!).toBeGreaterThan(base);
    expect(presentValue(10, 0.1, 0.02, 0.1, 0.25)!).toBeLessThan(base);
  });

  it("refuses a discount rate too close to terminal growth", () => {
    expect(presentValue(10, 0.05, 0.02, 0.025)).toBeNull();
  });
});

describe("impliedGrowth (reverse DCF)", () => {
  it("recovers the growth rate behind a present value", () => {
    const price = presentValue(5, 0.15, 0.025, 0.1, 0.3)!;
    expect(impliedGrowth(5, price, 0.025, 0.1, 0.3)).toBeCloseTo(0.15, 6);
    const withoutReinvestment = presentValue(5, 0.15, 0.025, 0.1)!;
    expect(impliedGrowth(5, withoutReinvestment, 0.025, 0.1)).toBeCloseTo(0.15, 6);
  });

  it("returns null when growth can't explain the price", () => {
    expect(impliedGrowth(5, 1e9, 0.025, 0.1, 0.3)).toBeNull();
    expect(impliedGrowth(5, 100, 0.025, 0.03)).toBeNull();
    // A return at or below the discount rate means growth adds no value.
    expect(impliedGrowth(5, 100, 0.025, 0.1, 0.08)).toBeNull();
  });
});
