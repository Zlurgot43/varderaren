// Name and ticker search for the search box. Avanza's search covers both
// Stockholm and US listings, so "volvo", "VOLV B" and "apple" all work.

import { searchStocks, type StockMatch } from "@/lib/providers/avanza";

/** Misspellings Avanza's search doesn't resolve by itself. */
const ALIASES: Record<string, string> = {
  erikson: "ericsson",
  ericson: "ericsson",
};

const MAX_RESULTS = 8;

/**
 * Turns what people type into what Avanza understands: drops a ".ST"
 * suffix, writes share classes with a space ("VOLV.B", "volv-b" → "VOLV B")
 * and resolves known misspellings.
 */
export function normalizeQuery(input: string): string {
  const query = input.trim().replace(/\.ST$/i, "");
  const shareClass = query.match(/^([\p{L}0-9&]+)[.\s-]([A-Za-z])$/u);
  const normalized = shareClass ? `${shareClass[1]} ${shareClass[2]}` : query;
  return ALIASES[normalized.toLowerCase()] ?? normalized;
}

export async function findStocks(input: string): Promise<StockMatch[]> {
  const query = normalizeQuery(input);
  if (query.length < 2) return [];
  return (await searchStocks(query)).slice(0, MAX_RESULTS);
}
