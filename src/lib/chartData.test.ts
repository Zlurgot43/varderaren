import { describe, expect, it } from "vitest";
import { assumptions, company } from "@/test/fixtures";
import { buildSeries, niceTicks } from "@/lib/chartData";
import { growthPath } from "@/lib/valuation/dcf";

describe("niceTicks", () => {
  it("uses round 1-2-5 steps that cover the data", () => {
    expect(niceTicks(0, 713.7e9)).toEqual([0, 2e11, 4e11, 6e11, 8e11]);
    expect(niceTicks(-50, 200)).toEqual([-100, 0, 100, 200]);
    expect(niceTicks(0, 15)).toEqual([0, 5, 10, 15]);
  });
});

describe("buildSeries", () => {
  const history = ["2022", "2023", "2024"].map((fiscalYear, i) => ({ fiscalYear, revenue: 100 + 10 * i }));

  it("projects along the same fading growth path as the DCF", () => {
    const series = buildSeries(company({ history, revenueGrowth: 0.1 }), assumptions, "revenue")!;
    const path = growthPath(0.1, assumptions.terminalGrowth, 5);
    expect(series.projected[0]).toEqual({ year: "2024", value: 120 });
    expect(series.projected[1].year).toBe("2025");
    expect(series.projected[1].value).toBeCloseTo(120 * (1 + path[0]));
    expect(series.projected[5].value).toBeCloseTo(path.reduce((value, g) => value * (1 + g), 120));
  });

  it("needs at least two reported years", () => {
    expect(buildSeries(company({ history: history.slice(0, 1) }), assumptions, "revenue")).toBeNull();
  });
});
