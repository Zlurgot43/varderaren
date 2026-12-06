// Checks the real data sources still answer in the format the app expects.
// Runs daily in CI (.github/workflows/upstream.yml) with `npm run test:upstream`,
// not with the unit tests. Avanza and Riksbanken need no keys; the FMP check
// runs only when an FMP_API_KEY is available.

import { describe, expect, it } from "vitest";
import { fetchAvanzaData, searchStocks } from "@/lib/providers/avanza";
import { fetchFmpData } from "@/lib/providers/fmp";
import { fetchRiskFreeRate } from "@/lib/providers/rates";

describe("live data sources", { timeout: 30_000 }, () => {
  it("Avanza search resolves a Stockholm ticker", async () => {
    const [first] = await searchStocks("VOLV B");
    expect(first?.ticker).toBe("VOLV-B.ST");
  });

  it("Avanza serves a stock snapshot in the expected format", async () => {
    const data = await fetchAvanzaData("VOLV-B.ST");
    expect(data.price).toBeGreaterThan(0);
    expect(data.epsTtm).toBeDefined();
    expect(data.sharesOutstanding).toBeGreaterThan(0);
  });

  it("Riksbanken publishes the Swedish 10-year yield", async () => {
    const { rate } = await fetchRiskFreeRate("SE");
    expect(rate).toBeGreaterThan(-0.01);
    expect(rate).toBeLessThan(0.15);
  });

  it.runIf(process.env.FMP_API_KEY)("Financial Modeling Prep serves fundamentals", async () => {
    const data = await fetchFmpData("AAPL");
    expect(data.epsTtm).toBeGreaterThan(0);
    expect(data.history?.length).toBeGreaterThan(1);
  });
});
