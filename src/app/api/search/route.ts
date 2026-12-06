import { NextResponse } from "next/server";
import { isDemoMode, searchSnapshots } from "@/lib/demo";
import { rateLimited } from "@/lib/http";
import { findStocks } from "@/lib/search";

export async function GET(request: Request) {
  const limited = rateLimited(request, "search", 120, 60 * 1000);
  if (limited) return limited;

  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (query.length < 2 || query.length > 40) return NextResponse.json({ results: [] });

  if (isDemoMode()) {
    const results = searchSnapshots(query).map(({ data }) => ({
      name: data.companyName,
      ticker: data.ticker,
      market: data.market,
      currency: data.currency,
    }));
    return NextResponse.json({ results });
  }

  try {
    return NextResponse.json({ results: await findStocks(query) });
  } catch {
    // Search is a convenience: typing a ticker still works without it.
    return NextResponse.json({ results: [] });
  }
}
