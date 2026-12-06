import { describe, expect, it } from "vitest";
import { assumptions, company } from "@/test/fixtures";
import { computeCagr } from "@/lib/valuation/cagr";
import { growthFor } from "@/lib/valuation/growth";

describe("growthFor", () => {
  it("uses the driver's own estimate", () => {
    expect(growthFor("earnings", company({ epsGrowth: 0.11 }), assumptions).rate).toBeCloseTo(0.11);
    expect(growthFor("revenue", company({ revenueGrowth: 0.04 }), assumptions).rate).toBeCloseTo(0.04);
  });

  it("approximates free cash flow growth with EBITDA growth", () => {
    const estimate = growthFor("fcf", company({ fcfGrowth: undefined, ebitdaGrowth: 0.09 }), assumptions);
    expect(estimate.rate).toBeCloseTo(0.09);
    expect(estimate.source).toContain("approximerad med EBITDA-tillväxt");
  });

  it("replaces an EPS decline that contradicts solid EBITDA growth", () => {
    const data = company({ epsGrowth: -0.27, ebitdaGrowth: 0.1 });
    expect(growthFor("earnings", data, assumptions).rate).toBeCloseTo(0.1);
  });

  it("keeps a genuine EPS decline when EBITDA doesn't contradict it", () => {
    const data = company({ epsGrowth: -0.08, ebitdaGrowth: 0.01 });
    expect(growthFor("earnings", data, assumptions).rate).toBeCloseTo(-0.08);
  });

  it("caps growth at a per-driver ceiling", () => {
    expect(growthFor("earnings", company({ epsGrowth: 0.6 }), assumptions).rate).toBeCloseTo(0.35);
    expect(growthFor("revenue", company({ revenueGrowth: 0.6 }), assumptions).rate).toBeCloseTo(0.25);
  });

  it("follows historical revenue growth when there is no forecast", () => {
    const data = company({ revenueGrowth: 0.05, epsGrowth: undefined, ebitdaGrowth: undefined, fcfGrowth: undefined });
    const estimate = growthFor("earnings", data, assumptions);
    expect(estimate.rate).toBeCloseTo(0.05);
    expect(estimate.source).toContain("approximerad med intäktstillväxt");
  });

  it("falls back to sustainable growth, capped at 7 %", () => {
    const noForecasts = { revenueGrowth: undefined, epsGrowth: undefined, ebitdaGrowth: undefined, fcfGrowth: undefined };
    // ROE 10 % × retention 60 % = 6 %
    expect(growthFor("earnings", company({ ...noForecasts, roe: 0.1, payoutRatio: 0.4 }), assumptions).rate).toBeCloseTo(0.06);
    // ROE 30 % × retention 80 % = 24 %, capped
    expect(growthFor("earnings", company({ ...noForecasts, roe: 0.3, payoutRatio: 0.2 }), assumptions).rate).toBeCloseTo(0.07);
  });

  it("treats an implausible collapse as missing data", () => {
    const data = company({ epsGrowth: -0.5, ebitdaGrowth: undefined, revenueGrowth: undefined, roe: undefined });
    expect(growthFor("earnings", data, assumptions).source).toBe("schablonantagande (data saknas)");
  });

  it("applies the sensitivity delta after the clamps", () => {
    expect(growthFor("earnings", company({ epsGrowth: 0.6 }), assumptions, 2).rate).toBeCloseTo(0.37);
  });
});

describe("computeCagr", () => {
  it("compounds between the first and last positive values", () => {
    expect(computeCagr([100, 110, 121])).toBeCloseTo(0.1);
    expect(computeCagr([-5, 100, null, 121])).toBeCloseTo(0.1);
  });

  it("needs two positive points", () => {
    expect(computeCagr([null, 5])).toBeNull();
    expect(computeCagr([])).toBeNull();
  });
});
