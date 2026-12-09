// Contract tests: real responses recorded from each data source
// (src/test/upstream/) are replayed through the providers with fetch
// stubbed, so URL routing, parsing and mapping are all exercised without
// network access or API keys.

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotInFreePlanError, NotValuableError } from "@/lib/errors";
import { fetchAvanzaData, searchStocks } from "@/lib/providers/avanza";
import { fetchFmpData } from "@/lib/providers/fmp";
import { fetchTwelveDataQuote } from "@/lib/providers/twelvedata";

const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../test/upstream/${name}.json`, import.meta.url), "utf8"));

type Route = [urlFragment: string, body: unknown, status?: number];

/** Answers each request with the first route whose fragment appears in its URL. */
function stubFetch(routes: Route[]) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const route = routes.find(([fragment]) => url.includes(fragment));
    if (!route) throw new Error(`Unexpected request: ${url}`);
    const [, body, status = 200] = route;
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Avanza", () => {
  // The analysis fixture keeps only the sections the provider reads.
  const volvo: Route[] = [
    ["/search/filtered-search", fixture("avanza-search-volv-b")],
    ["/market-guide/stock/5269/details", fixture("avanza-details-5269")],
    ["/market-guide/stock/5269/analysis", fixture("avanza-analysis-5269")],
    ["/market-guide/stock/5269", fixture("avanza-guide-5269")],
  ];

  it("maps a Stockholm stock's snapshot", async () => {
    stubFetch(volvo);
    const data = await fetchAvanzaData("VOLV-B.ST");
    expect(data).toMatchObject({
      ticker: "VOLV-B.ST",
      companyName: "Volvo B",
      market: "SE",
      currency: "SEK",
      // Avanza lists sectors most specific first.
      sector: "Industri",
      industry: "Lastbilar & Tunga Fordon",
      price: 345.3,
      epsTtm: 19.21,
      roe: 0.2041,
      sharesOutstanding: 2_033_452_084,
    });
    // Payout from the dividend yield: 345.30 × 2.46 % / 19.21
    expect(data.payoutRatio).toBeCloseTo((345.3 * 0.0246) / 19.21);
    expect(data.ebitdaTtm).toBeUndefined();
    // The business description, for picking peers by what the company does.
    expect(data.description).toBe(fixture("avanza-details-5269").company.description);
  });

  it("builds yearly history and revenue growth from the analysis tab", async () => {
    stubFetch(volvo);
    const data = await fetchAvanzaData("VOLV-B.ST");
    expect(data.history?.map((year) => year.fiscalYear)).toEqual(
      ["2016", "2017", "2018", "2019", "2020", "2021", "2022", "2023", "2024", "2025"],
    );
    expect(data.history?.[0]).toMatchObject({ revenue: 301_914_000_000, eps: 6.48 });
    // Revenue CAGR 2016–2025; earnings growth then follows it (no forecasts on Avanza).
    expect(data.revenueGrowth).toBeCloseTo((data.history![9].revenue! / 301_914_000_000) ** (1 / 9) - 1);
    expect(data.epsGrowth).toBeUndefined();
  });

  it("still works when the analysis tab is unavailable", async () => {
    stubFetch([volvo[0], volvo[1], ["/market-guide/stock/5269/analysis", "error", 500], volvo[3]]);
    const data = await fetchAvanzaData("VOLV-B.ST");
    expect(data.history).toBeUndefined();
    expect(data.epsTtm).toBe(19.21);
  });

  it("fails loudly when Avanza changes its format", async () => {
    const guide = fixture("avanza-guide-5269");
    delete guide.quote;
    stubFetch([volvo[0], volvo[1], volvo[2], ["/market-guide/stock/5269", guide]]);
    await expect(fetchAvanzaData("VOLV-B.ST")).rejects.toThrow(/ändrat formatet/);
  });

  it("finds stocks by name in the app's ticker format", async () => {
    stubFetch(volvo);
    const [first] = await searchStocks("VOLV B");
    expect(first).toMatchObject({ name: "Volvo B", ticker: "VOLV-B.ST", market: "SE" });
  });
});

describe("Financial Modeling Prep", () => {
  const endpoints = [
    "profile",
    "quote",
    "key-metrics",
    "ratios",
    "income-statement",
    "balance-sheet-statement",
    "cash-flow-statement",
    "analyst-estimates",
    "price-target-consensus",
  ];
  const apple = (overrides: Record<string, unknown> = {}): Route[] =>
    endpoints.map((name) => [`/stable/${name}?`, overrides[name] ?? fixture(`fmp-aapl-${name}`)]);

  beforeEach(() => vi.stubEnv("FMP_API_KEY", "test-key"));

  it("maps fundamentals, history and forward growth", async () => {
    stubFetch(apple());
    const data = await fetchFmpData("aapl");
    expect(data).toMatchObject({ ticker: "AAPL", currency: "USD", market: "US", price: 345.87, epsTtm: 8.98 });
    expect(data.description).toMatch(/^Apple Inc\. is a global technology corporation/);
    expect(data.sharesOutstanding).toBeCloseTo(5_026_252_014_000 / 345.87);
    expect(data.history?.map((year) => year.fiscalYear)).toEqual(["2022", "2023", "2024", "2025", "2026"]);
    // Estimate to estimate, for the first two fiscal years after the latest report (FY2027 → FY2028).
    expect(data.epsGrowth).toBeCloseTo(10.50696 / 9.4347 - 1);
    expect(data.growthBasis?.epsGrowth).toBe("analytikerprognos");
    expect(data.analystPriceTarget?.median).toBeGreaterThan(0);
  });

  it("reports a symbol outside the free plan as such, so another source can be tried", async () => {
    stubFetch([["/stable/", "Premium Query Parameter: not available under your current subscription", 402]]);
    await expect(fetchFmpData("CAT")).rejects.toBeInstanceOf(NotInFreePlanError);
  });

  it("hands over to another source when the daily quota is used up", async () => {
    stubFetch([["/stable/", "Limit Reach. Please upgrade your plan or visit our documentation", 429]]);
    await expect(fetchFmpData("AAPL")).rejects.toThrow(
      new NotInFreePlanError("Financial Modeling Prep har nått sin dagsgräns för i dag."),
    );
  });

  it("refuses to value an ADR whose statements are in another currency than its price", async () => {
    const income = fixture("fmp-aapl-income-statement").map((year: object) => ({ ...year, reportedCurrency: "JPY" }));
    stubFetch(apple({ "income-statement": income }));
    await expect(fetchFmpData("SONY")).rejects.toBeInstanceOf(NotValuableError);
  });
});

describe("Twelve Data", () => {
  it("reads a real-time quote", async () => {
    vi.stubEnv("TWELVEDATA_API_KEY", "test-key");
    stubFetch([["api.twelvedata.com/quote", fixture("twelvedata-quote-aapl")]]);
    expect(await fetchTwelveDataQuote("AAPL")).toEqual({ price: 345.87, percentChange: expect.closeTo(-0.2825, 3) });
  });
});

describe("risk-free rates", () => {
  // The rates are cached per process, so each test loads a fresh copy of the module.
  beforeEach(() => vi.resetModules());

  it("uses Riksbanken's 10-year yield for Sweden", async () => {
    stubFetch([["api.riksbank.se", fixture("riksbank-segvb10yc")]]);
    const { getAssumptions } = await import("@/lib/providers/rates");
    const assumptions = await getAssumptions("SE");
    expect(assumptions.riskFreeRate).toBeCloseTo(0.02999);
    expect(assumptions.riskFreeSource).toContain("2026-12-04");
  });

  it("uses the 20-year Treasury yield for the US", async () => {
    vi.stubEnv("FMP_API_KEY", "test-key");
    stubFetch([["/stable/treasury-rates", fixture("fmp-treasury-rates")]]);
    const { getAssumptions } = await import("@/lib/providers/rates");
    expect((await getAssumptions("US")).riskFreeRate).toBeCloseTo(0.0542);
  });

  it("falls back to the static default when the source is down", async () => {
    stubFetch([["api.riksbank.se", "unavailable", 503]]);
    const { getAssumptions } = await import("@/lib/providers/rates");
    const { MARKET_DEFAULTS } = await import("@/lib/valuation/assumptions");
    expect(await getAssumptions("SE")).toEqual(MARKET_DEFAULTS.SE);
  });
});
