import { describe, expect, it } from "vitest";
import { FORECAST_YEARS, growthPath, impliedGrowth, presentValue } from "@/lib/valuation/dcf";

describe("growthPath", () => {
  it("fades linearly from near-term to terminal growth over the forecast horizon", () => {
    const path = growthPath(0.12, 0.02);
    expect(path).toHaveLength(FORECAST_YEARS);
    expect(path[0]).toBeCloseTo(0.12);
    expect(path[FORECAST_YEARS - 1]).toBeCloseTo(0.02);
    const steps = path.slice(1).map((g, i) => g - path[i]);
    steps.forEach((step) => expect(step).toBeCloseTo(steps[0]));
  });

  it("returns the start of the same path when truncated", () => {
    expect(growthPath(0.12, 0.02, 3)).toEqual(growthPath(0.12, 0.02).slice(0, 3));
  });
});

describe("presentValue", () => {
  it("reduces to the Gordon growth formula when growth is constant", () => {
    // base × (1 + g) / (r − g) = 1.02 / 0.06
    expect(presentValue(1, 0.02, 0.02, 0.08)).toBeCloseTo(17, 8);
  });

  it("is worth more with higher growth and less with a higher discount rate", () => {
    const base = presentValue(10, 0.1, 0.02, 0.09)!;
    expect(presentValue(10, 0.12, 0.02, 0.09)!).toBeGreaterThan(base);
    expect(presentValue(10, 0.1, 0.02, 0.1)!).toBeLessThan(base);
  });

  it("refuses a discount rate too close to terminal growth", () => {
    expect(presentValue(10, 0.05, 0.02, 0.025)).toBeNull();
  });
});

describe("impliedGrowth (reverse DCF)", () => {
  it("recovers the growth rate behind a present value", () => {
    const price = presentValue(5, 0.15, 0.025, 0.1)!;
    expect(impliedGrowth(5, price, 0.025, 0.1)).toBeCloseTo(0.15, 6);
  });

  it("returns null when no plausible growth rate reaches the target", () => {
    expect(impliedGrowth(5, 1e9, 0.025, 0.1)).toBeNull();
    expect(impliedGrowth(5, 100, 0.025, 0.03)).toBeNull();
  });
});
