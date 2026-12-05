import { describe, expect, it } from "vitest";
import type { ModelId, ValuationResult } from "@/lib/types";
import { assumptions, company, peer } from "@/test/fixtures";
import { costOfCapital, costOfEquity } from "@/lib/valuation/assumptions";
import { isTechCompany, runValuation, signalFor } from "@/lib/valuation/consensus";
import { presentValue } from "@/lib/valuation/dcf";

const model = (result: ValuationResult, id: ModelId) => result.models.find((m) => m.id === id)!;

// Fixture: rf 5 %, ERP 5 %, beta 1 → cost of equity 10 %.
// Debt 2 000 vs market cap 10 000, cost of debt (5 % + 1 %) × (1 − 20 % tax) = 4.8 %
// → WACC (10 000 × 10 % + 2 000 × 4.8 %) / 12 000 = 9.133 %.
describe("cost of capital", () => {
  it("follows CAPM and weights debt at its after-tax cost", () => {
    expect(costOfEquity(assumptions, 1.2)).toBeCloseTo(0.11);
    const capital = costOfCapital(company(), assumptions);
    expect(capital.costOfEquity).toBeCloseTo(0.1);
    expect(capital.wacc).toBeCloseTo(1096 / 12_000);
    expect(capital.equityOnly).toBe(false);
  });

  it("falls back to the cost of equity without debt data", () => {
    const capital = costOfCapital(company({ totalDebt: undefined }), assumptions);
    expect(capital.wacc).toBeCloseTo(0.1);
    expect(capital.equityOnly).toBe(true);
  });

  it("shifts both rates with the discount-rate slider", () => {
    const capital = costOfCapital(company(), assumptions, 1);
    expect(capital.costOfEquity).toBeCloseTo(0.11);
    expect(capital.wacc).toBeCloseTo(1096 / 12_000 + 0.01);
  });
});

describe("models", () => {
  const result = runValuation(company(), [], assumptions);

  it("prices P/E with the payout implied by ROE and steady-state growth", () => {
    // steady g = (8 % + 2 %) / 2 = 5 %, payout = 1 − 5 % / 20 % = 75 %
    // P/E = 0.75 × 1.05 / (10 % − 5 %) = 15.75 → 6 × 15.75
    expect(model(result, "pe").fairValue).toBeCloseTo(94.5);
  });

  it("converts EBITDA to cash before capitalizing it", () => {
    // conversion 700 / 1 200, g = (6 % + 2 %) / 2 = 4 %
    const conversion = 700 / 1_200;
    const wacc = 1096 / 12_000;
    const multiple = (conversion * 1.04) / (wacc - 0.04);
    expect(model(result, "ev_ebitda").fairValue).toBeCloseTo((1_200 * multiple - 2_000 + 500) / 100);
  });

  it("prices P/B from ROE against the cost of equity", () => {
    // (20 % − 5 %) / (10 % − 5 %) = 3 → 30 × 3
    expect(model(result, "pb").fairValue).toBeCloseTo(90);
  });

  it("applies Graham's formula with Y = risk-free rate + AAA spread", () => {
    // 6 × (8.5 + 2 × 8) × 4.4 / 6
    expect(model(result, "graham").fairValue).toBeCloseTo(107.8);
  });

  it("discounts EPS along the shared growth path", () => {
    expect(model(result, "dcf_eps").fairValue).toBeCloseTo(presentValue(6, 0.08, 0.02, 0.1)!);
  });

  it("bounds an exploding multiple and says so", () => {
    const pe = model(runValuation(company({ epsGrowth: 0.35 }), [], assumptions), "pe");
    expect(pe.fairValue).toBeCloseTo(6 * 40);
    expect(pe.inputsNote).toContain("begränsat");
  });

  it("excludes models whose inputs are missing instead of guessing", () => {
    const swedish = runValuation(
      company({ ebitdaTtm: undefined, fcfTtm: undefined, totalDebt: undefined, totalCash: undefined }),
      [],
      assumptions,
    );
    for (const id of ["dcf_fcf", "ev_ebitda", "relative"] as const) {
      expect(model(swedish, id).excluded).toBe(true);
      expect(model(swedish, id).excludedReason).toBeTruthy();
    }
    expect(model(runValuation(company({ epsTtm: -1 }), [], assumptions), "dcf_eps").excluded).toBe(true);
  });
});

describe("relative valuation", () => {
  const peers = [
    peer({ pe: 10, evEbitda: 8, ps: 1 }),
    peer({ pe: 15, evEbitda: 10, ps: 2 }),
    peer({ pe: 30, evEbitda: 14, ps: 9 }),
    peer({ resolved: false, pe: 90, evEbitda: 90, ps: 90 }),
  ];

  it("applies the peers' median P/E and EV/EBITDA to the company's own figures", () => {
    // P/E 15 × 6 = 90; EV/EBITDA 10 × 1 200 − 2 000 + 500 → 105 per share
    const relative = model(runValuation(company(), peers, assumptions), "relative");
    expect(relative.fairValue).toBeCloseTo((90 + 105) / 2);
  });

  it("falls back to P/S only without positive earnings", () => {
    const lossMaker = company({ epsTtm: -1, ebitdaTtm: -100 });
    // P/S 2 × 50
    expect(model(runValuation(lossMaker, peers, assumptions), "relative").fairValue).toBeCloseTo(100);
  });

  it("needs at least three usable peers", () => {
    const relative = model(runValuation(company(), peers.slice(1), assumptions), "relative");
    expect(relative.excluded).toBe(true);
  });
});

describe("consensus", () => {
  it("rescales the weights of the remaining models to 100 %", () => {
    const result = runValuation(company({ ebitdaTtm: undefined, totalDebt: undefined }), [], assumptions);
    const weights = result.models.map((m) => m.normalizedWeight);
    expect(weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    // DCF (EPS) 20 of the remaining 45 base points
    expect(model(result, "dcf_eps").normalizedWeight).toBeCloseTo(0.2 / 0.45);
  });

  it("is the weighted average of the included models", () => {
    const result = runValuation(company(), [], assumptions);
    const expected = result.models.reduce((sum, m) => sum + (m.fairValue ?? 0) * m.normalizedWeight, 0);
    expect(result.consensus.fairValue).toBeCloseTo(expected);
    expect(result.consensus.upsidePct).toBeCloseTo(expected / 100 - 1);
  });

  it("keeps P/B and Graham as unweighted references for technology companies", () => {
    const result = runValuation(company({ sector: "Technology", industry: "Consumer Electronics" }), [], assumptions);
    for (const id of ["pb", "graham"] as const) {
      expect(model(result, id).isReference).toBe(true);
      expect(model(result, id).normalizedWeight).toBe(0);
      expect(model(result, id).fairValue).not.toBeNull();
    }
    expect(result.consensus.includedModels).not.toContain("pb");
  });

  it("solves the reverse DCF for the current price", () => {
    const result = runValuation(company(), [], assumptions);
    const implied = result.impliedEpsGrowth!;
    expect(presentValue(6, implied, 0.02, result.capital.costOfEquity)).toBeCloseTo(100, 4);
  });

  it("values a company without a share price in absolute terms", () => {
    const result = runValuation(company({ price: 0, hasMarketPrice: false }), [], assumptions);
    expect(result.consensus.fairValue).toBeGreaterThan(0);
    expect(result.consensus.upsidePct).toBeNull();
    expect(result.consensus.signal).toBeNull();
    expect(result.impliedEpsGrowth).toBeNull();
  });

  it("responds to the sensitivity sliders", () => {
    const base = model(runValuation(company(), [], assumptions), "dcf_eps").fairValue!;
    const faster = model(runValuation(company(), [], assumptions, { growthDeltaPp: 2 }), "dcf_eps").fairValue!;
    const costlier = model(runValuation(company(), [], assumptions, { discountDeltaPp: 1 }), "dcf_eps").fairValue!;
    expect(faster).toBeGreaterThan(base);
    expect(costlier).toBeLessThan(base);
  });
});

describe("signalFor", () => {
  it("flips at ±15 %", () => {
    expect(signalFor(0.15)).toBe("KÖPVÄRD");
    expect(signalFor(0.1)).toBe("NEUTRAL");
    expect(signalFor(-0.15)).toBe("DYR");
    expect(signalFor(null)).toBeNull();
  });
});

describe("isTechCompany", () => {
  it.each([
    ["Technology", "Consumer Electronics"],
    ["Communication Services", "Internet Content & Information"],
    ["Teknologi", "Telekomutrustning"],
    ["Industrials", "IT-konsulter"],
  ])("recognizes %s / %s", (sector, industry) => {
    expect(isTechCompany({ sector, industry })).toBe(true);
  });

  it.each([
    ["Financial Services", "Financial - Capital Markets"],
    ["Utilities", "Utilities - Regulated Electric"],
    ["Healthcare", "Biotechnology"],
    ["Industri", "Lastbilar & Tunga Fordon"],
  ])("does not match words that merely contain 'it' or 'technology': %s / %s", (sector, industry) => {
    expect(isTechCompany({ sector, industry })).toBe(false);
  });
});
