// Twelve Data: real-time quotes for US stocks. The free plan has no
// fundamentals and no Nordic exchanges, so it is only used to refresh the
// price on top of FMP's data.

export interface TwelveDataQuote {
  price: number;
  percentChange: number;
}

/** Best effort: null on any failure, so the caller keeps FMP's price. */
export async function fetchTwelveDataQuote(ticker: string): Promise<TwelveDataQuote | null> {
  const key = process.env.TWELVEDATA_API_KEY;
  if (!key) return null;
  try {
    const url = new URL("https://api.twelvedata.com/quote");
    url.searchParams.set("symbol", ticker.toUpperCase());
    url.searchParams.set("apikey", key);
    const res = await fetch(url, { cache: "no-store" });
    const json = await res.json();
    if (!res.ok || json.status === "error") return null;

    const price = parseFloat(json.close);
    const percentChange = parseFloat(json.percent_change);
    return Number.isFinite(price) ? { price, percentChange } : null;
  } catch {
    return null;
  }
}
