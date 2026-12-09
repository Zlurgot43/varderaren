import { describe, expect, it } from "vitest";
import type { ModelId, ValuationResult } from "@/lib/types";
import { assumptions, company, peer } from "@/test/fixtures";
import { adjustedBeta, costOfCapital, costOfEquity } from "@/lib/valuation/assumptions";
import { runValuation, sectorProfile, signalFor } from "@/lib/valuation/consensus";
import { averageGrowth, compoundGrowth, presentValue } from "@/lib/valuation/dcf";

const model = (result: ValuationResult, id: ModelId) => result.models.find((m) => m.id === id)!;

// Fixture: rf 5 %, ERP 5 %, beta 1 → cost of equity 10 %.
// Debt 2 000 vs market cap 10 000, cost of debt (5 % + 1 %) × (1 − 20 % tax) = 4.8 %
// → WACC (10 000 × 10 % + 2 000 × 4.8 %) / 12 000 = 9.133 %.
const WACC = 1096 / 12_000;

describe("cost of capital", () => {
  it("follows CAPM and weights debt at its after-tax cost", () => {
    expect(costOfEquity(assumptions, 1.2)).toBeCloseTo(0.11);
    const capital = costOfCapital(company(), assumptions);
    expect(capital.costOfEquity).toBeCloseTo(0.1);
    expect(capital.wacc).toBeCloseTo(WACC);
    expect(capital.equityOnly).toBe(false);
  });

  it("shrinks the reported beta toward 1 before pricing equity", () => {
    expect(adjustedBeta(1.6)).toBeCloseTo(1.402);
    expect(adjustedBeta(0.4)).toBeCloseTo(0.598);
    expect(adjustedBeta(undefined)).toBe(1);
    const capital = costOfCapital(company({ beta: 1.6 }), assumptions);
    expect(capital.beta).toBeCloseTo(1.402);
    expect(capital.costOfEquity).toBeCloseTo(0.05 + 1.402 * 0.05);
  });

  it("falls back to the cost of equity without debt data", () => {
    const capital = costOfCapital(company({ totalDebt: undefined }), assumptions);
    expect(capital.wacc).toBeCloseTo(0.1);
    expect(capital.equityOnly).toBe(true);
  });

  it("shifts both rates with the discount-rate slider", () => {
    const capital = costOfCapital(company(), assumptions, 1);
    expect(capital.costOfEquity).toBeCloseTo(0.11);
    expect(capital.wacc).toBeCloseTo(WACC + 0.01);
  });
});

describe("models", () => {
  const result = runValuation(company(), [], assumptions);
  // The single-stage multiples use the average of the DCFs' growth path.
  const epsG = averageGrowth(0.08, 0.02);
  const ebitdaG = averageGrowth(0.06, 0.02);

  it("discounts only the earnings left after the reinvestment growth requires", () => {
    expect(model(result, "dcf_eps").fairValue).toBeCloseTo(presentValue(6, 0.08, 0.02, 0.1, 0.2)!);
    expect(model(result, "dcf_eps").fairValue!).toBeLessThan(presentValue(6, 0.08, 0.02, 0.1)!);
  });

  it("prices P/E with the payout implied by ROE, the same reinvestment the DCF deducts", () => {
    const payout = 1 - epsG / 0.2;
    expect(model(result, "pe").fairValue).toBeCloseTo((6 * payout * (1 + epsG)) / (0.1 - epsG));
  });

  it("adds after-tax interest back to free cash flow before discounting at WACC", () => {
    const withInterest = runValuation(company({ interestExpense: 100 }), [], assumptions);
    // FCF to the firm = 700 + 100 × (1 − 20 %)
    const enterpriseValue = presentValue(780, 0.06, 0.02, WACC)!;
    expect(model(withInterest, "dcf_fcf").fairValue).toBeCloseTo((enterpriseValue - 2_000 + 500) / 100);
  });

  it("converts EBITDA to cash before capitalizing it", () => {
    const multiple = ((700 / 1_200) * (1 + ebitdaG)) / (WACC - ebitdaG);
    expect(model(result, "ev_ebitda").fairValue).toBeCloseTo((1_200 * multiple - 2_000 + 500) / 100);
  });

  it("prices P/B from ROE against the cost of equity", () => {
    expect(model(result, "pb").fairValue).toBeCloseTo((30 * (0.2 - epsG)) / (0.1 - epsG));
  });

  it("applies Graham's formula with Y = risk-free rate + AAA spread, as a reference only", () => {
    // 6 × (8.5 + 2 × 8) × 4.4 / 6
    expect(model(result, "graham").fairValue).toBeCloseTo(107.8);
    expect(model(result, "graham").isReference).toBe(true);
    expect(model(result, "graham").normalizedWeight).toBe(0);
  });

  it("shows the calculation behind every value", () => {
    for (const m of result.models.filter((m) => !m.excluded)) {
      expect(m.calculation?.length).toBeGreaterThan(0);
    }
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
    expect(result.models.reduce((sum, m) => sum + m.normalizedWeight, 0)).toBeCloseTo(1);
    // Left: DCF (EPS) 20, P/E 10 and P/B 5 base points.
    expect(model(result, "dcf_eps").normalizedWeight).toBeCloseTo(0.2 / 0.35);
  });

  it("is the weighted average of the included models, inside their range", () => {
    const result = runValuation(company(), [], assumptions);
    const expected = result.models.reduce((sum, m) => sum + (m.fairValue ?? 0) * m.normalizedWeight, 0);
    const { fairValue, upsidePct, range } = result.consensus;
    expect(fairValue).toBeCloseTo(expected);
    expect(upsidePct).toBeCloseTo(expected / 100 - 1);
    expect(range!.low).toBeLessThanOrEqual(fairValue!);
    expect(range!.high).toBeGreaterThanOrEqual(fairValue!);
  });

  it("keeps P/B as an unweighted reference for technology companies", () => {
    const result = runValuation(company({ sector: "Technology", industry: "Consumer Electronics" }), [], assumptions);
    expect(result.profile.id).toBe("technology");
    expect(model(result, "pb").isReference).toBe(true);
    expect(model(result, "pb").normalizedWeight).toBe(0);
    expect(model(result, "pb").fairValue).not.toBeNull();
  });

  it("values banks on book value and skips cash-flow models", () => {
    const result = runValuation(company({ sector: "Finans", industry: "Traditionell Bankverksamhet" }), [], assumptions);
    expect(result.profile.id).toBe("bank");
    expect(result.profile.note).toBeTruthy();
    expect(model(result, "dcf_fcf").excluded).toBe(true);
    expect(model(result, "ev_ebitda").excluded).toBe(true);
    // P/B 30 of the remaining 70 base points (no peers).
    expect(model(result, "pb").normalizedWeight).toBeCloseTo(0.3 / 0.7);
  });

  it("values property companies at book value, their net asset value, and nothing else", () => {
    const property = company({ sector: "Fastigheter", industry: "Kommersiella Fastigheter" });
    const result = runValuation(property, [peer(), peer(), peer()], assumptions);
    expect(result.profile.id).toBe("netAssetValue");
    expect(result.consensus.includedModels).toEqual(["pb"]);
    expect(result.consensus.fairValue).toBeCloseTo(30);
    // Their profit is mostly value changes, so the earnings models and the reverse DCF stay out.
    for (const id of ["dcf_eps", "pe", "relative", "graham"] as const) expect(model(result, id).excluded).toBe(true);
    expect(result.expectation).toBeNull();
  });

  it("discounts a holding company's net asset value when investors demand more than the holdings earn", () => {
    const holding = company({ sector: "Finans", industry: "Investmentbolag", revenuePerShare: 0 });
    const result = runValuation(holding, [], assumptions, { discountDeltaPp: 1 });
    // Holdings expected to earn the base 10 %, investors demand 11 %: P/B = (10 % − 2 %) / (11 % − 2 %).
    expect(result.consensus.fairValue).toBeCloseTo((30 * 0.08) / 0.09);
  });

  it("values an investment company with its own operations on earnings, not book value", () => {
    const result = runValuation(company({ sector: "Finans", industry: "Investmentbolag" }), [], assumptions);
    expect(result.profile.id).toBe("holdingWithOperations");
    expect(result.profile.note).toBeTruthy();
    expect(model(result, "dcf_fcf").excluded).toBe(false);
    // The standard weights: P/B 5 of the 70 base points left without peers.
    expect(model(result, "pb").normalizedWeight).toBeCloseTo(0.05 / 0.7);
  });

  it("translates the reverse DCF into ten-year earnings growth", () => {
    const result = runValuation(company(), [], assumptions);
    const { impliedNearTerm, impliedCagr, impliedEps, eps } = result.expectation!;
    expect(presentValue(6, impliedNearTerm, 0.02, result.capital.costOfEquity, 0.2)).toBeCloseTo(100, 4);
    expect(impliedCagr).toBeCloseTo(compoundGrowth(impliedNearTerm, 0.02));
    expect(impliedEps).toBeCloseTo(eps * (1 + impliedCagr) ** 10);
  });

  it("values a company without a share price in absolute terms", () => {
    const result = runValuation(company({ price: 0, hasMarketPrice: false }), [], assumptions);
    expect(result.consensus.fairValue).toBeGreaterThan(0);
    expect(result.consensus.upsidePct).toBeNull();
    expect(result.consensus.signal).toBeNull();
    expect(result.expectation).toBeNull();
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

describe("sectorProfile", () => {
  it.each([
    ["Technology", "Consumer Electronics", "technology"],
    ["Communication Services", "Internet Content & Information", "technology"],
    ["Teknologi", "Telekomutrustning", "technology"],
    ["Industrials", "IT-konsulter", "technology"],
    ["Financial Services", "Banks - Regional", "bank"],
    ["Finans", "Traditionell Bankverksamhet", "bank"],
    ["Financial Services", "Insurance - Life", "bank"],
    ["Fastigheter", "Kommersiella Fastigheter", "netAssetValue"],
    ["Finans", "Investmentbolag", "netAssetValue"],
    ["Real Estate", "REIT - Industrial", "netAssetValue"],
  ] as const)("classifies %s / %s as %s", (sector, industry, profile) => {
    expect(sectorProfile({ sector, industry })).toBe(profile);
  });

  it.each([
    ["Financial Services", "Financial - Credit Services"],
    ["Financial Services", "Financial - Data & Stock Exchanges"],
    ["Utilities", "Utilities - Regulated Electric"],
    ["Healthcare", "Biotechnology"],
    ["Industri", "Lastbilar & Tunga Fordon"],
  ])("treats %s / %s as a general company (no substring matches)", (sector, industry) => {
    expect(sectorProfile({ sector, industry })).toBe("general");
  });

  // Revenue and equity per share as Avanza reports them (December 2026).
  it.each([
    ["Investor", 0, 358.83, "netAssetValue"],
    ["Spiltan", 3.41, 274.78, "netAssetValue"],
    ["Lundbergs", 114.58, 780.97, "holdingWithOperations"],
    ["EQT", 27.39, 73.21, "holdingWithOperations"],
    ["Latour", 44.64, 73.15, "holdingWithOperations"],
  ] as const)("tells a pure holding company from one with operations: %s", (_, revenuePerShare, bookValuePerShare, profile) => {
    expect(sectorProfile({ sector: "Finans", industry: "Investmentbolag", revenuePerShare, bookValuePerShare })).toBe(profile);
  });

  it("keeps property companies on net asset value although they have revenue", () => {
    const castellum = { sector: "Fastigheter", industry: "Kommersiella Fastigheter", revenuePerShare: 21.8, bookValuePerShare: 172.93 };
    expect(sectorProfile(castellum)).toBe("netAssetValue");
  });
});
