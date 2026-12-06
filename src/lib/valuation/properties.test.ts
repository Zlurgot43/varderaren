// Property-based tests: invariants that must hold for any economically
// valid input, checked against hundreds of generated cases (fast-check).

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { assumptions, company, peer } from "@/test/fixtures";
import { runValuation } from "@/lib/valuation/consensus";
import { impliedGrowth, presentValue } from "@/lib/valuation/dcf";

const rate = (min: number, max: number) => fc.double({ min, max, noNaN: true, noDefaultInfinity: true });

const growth = rate(-0.2, 0.5);
const terminal = rate(0, 0.03);
const discountRate = rate(0.06, 0.15);

describe("DCF", () => {
  it("is worth less the higher the discount rate", () => {
    fc.assert(
      fc.property(growth, terminal, discountRate, rate(0.001, 0.03), fc.boolean(), (g, gT, r, bump, reinvest) => {
        // A return above every growth rate keeps all payouts positive.
        const roe = reinvest ? 0.6 : undefined;
        expect(presentValue(10, g, gT, r + bump, roe)!).toBeLessThan(presentValue(10, g, gT, r, roe)!);
      }),
    );
  });

  it("is worth more with faster growth when the return on reinvestment beats the discount rate", () => {
    fc.assert(
      fc.property(rate(-0.2, 0.4), terminal, discountRate, rate(0.01, 0.1), rate(0.02, 1), (g, gT, r, faster, premium) => {
        const roe = r + premium;
        expect(presentValue(10, g + faster, gT, r, roe)!).toBeGreaterThan(presentValue(10, g, gT, r, roe)!);
      }),
    );
  });

  it("solves the reverse DCF back to the growth that produced the price", () => {
    fc.assert(
      fc.property(growth, terminal, discountRate, rate(0.02, 1.5), (g, gT, r, premium) => {
        const roe = r + premium;
        const price = presentValue(10, g, gT, r, roe)!;
        expect(impliedGrowth(10, price, gT, r, roe)).toBeCloseTo(g, 6);
      }),
    );
  });
});

const companyInputs = fc.record({
  price: rate(5, 2_000),
  epsTtm: rate(-5, 50),
  roe: rate(-0.2, 1.5),
  beta: rate(0.4, 2),
  epsGrowth: rate(-0.25, 0.6),
  ebitdaGrowth: rate(-0.25, 0.6),
  fcfTtm: rate(-500, 3_000),
  totalDebt: rate(0, 10_000),
  sector: fc.constantFrom("Industrials", "Technology", "Finans", "Fastigheter"),
});

const peers = fc.array(fc.record({ pe: rate(4, 60), evEbitda: rate(3, 30), ps: rate(0.3, 15) }), { maxLength: 5 });

describe("consensus", () => {
  it("weighs the included models to exactly 100 % and lands inside their range", () => {
    fc.assert(
      fc.property(companyInputs, peers, (inputs, multiples) => {
        const result = runValuation(company(inputs), multiples.map((m) => peer(m)), assumptions);
        const total = result.models.reduce((sum, m) => sum + m.normalizedWeight, 0);
        const { fairValue, range } = result.consensus;
        if (fairValue == null) {
          expect(total).toBe(0);
          return;
        }
        expect(total).toBeCloseTo(1, 9);
        expect(fairValue).toBeGreaterThanOrEqual(range!.low - 1e-9);
        expect(fairValue).toBeLessThanOrEqual(range!.high + 1e-9);
      }),
    );
  });

  it("never rises when the required return rises", () => {
    fc.assert(
      fc.property(companyInputs, rate(0.25, 3), (inputs, bump) => {
        const base = runValuation(company(inputs), [], assumptions).consensus.fairValue;
        const stricter = runValuation(company(inputs), [], assumptions, { discountDeltaPp: bump }).consensus.fairValue;
        if (base == null || stricter == null) return;
        // Floating-point slack, scaled to the balance-sheet figures the value is netted from.
        expect(stricter).toBeLessThanOrEqual(base + 1e-6);
      }),
    );
  });
});
