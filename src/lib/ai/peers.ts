import { z } from "zod";
import { structuredGenerate, type GeminiSchema } from "@/lib/ai/structured";
import type { FinancialData, PeerCompany } from "@/lib/types";
import { formatNumber } from "@/lib/format";

/** More candidates than needed: some can't be priced (data coverage, foreign reporting currency). */
const PEER_COUNT = 6;

const PeerSchema = z.object({
  peers: z.array(z.object({ ticker: z.string(), name: z.string(), rationale: z.string() })).min(1),
});

const PEER_GEMINI_SCHEMA: GeminiSchema = {
  type: "OBJECT",
  properties: {
    peers: {
      type: "ARRAY",
      minItems: PEER_COUNT,
      maxItems: PEER_COUNT,
      items: {
        type: "OBJECT",
        properties: {
          ticker: {
            type: "STRING",
            description: "US-listed: the plain symbol (MSFT). Nasdaq Stockholm: SYMBOL.ST with a dash for share class (ERIC-B.ST).",
          },
          name: { type: "STRING" },
          rationale: { type: "STRING", description: "One short sentence in Swedish on why the company is comparable." },
        },
        required: ["ticker", "name", "rationale"],
      },
    },
  },
  required: ["peers"],
};

const SYSTEM_INSTRUCTION = `You are an equity research analyst selecting peers for a relative valuation.
Pick ${PEER_COUNT} publicly traded companies with the closest business model and industry, most comparable first;
size matters less. Only use companies whose primary listing is on NYSE, Nasdaq (US) or Nasdaq Stockholm. Never pick
ADRs or other secondary listings of foreign companies: their financial statements are in another currency than the
share price. For a Swedish company, prefer peers listed on Nasdaq Stockholm. Never include the target company itself.
Write each rationale in Swedish.`;

/** Asks the model for comparable companies; their market data is fetched separately (providers/peers.ts). */
export async function identifyPeers(data: FinancialData): Promise<PeerCompany[]> {
  const marketCap = data.marketCap ? `${formatNumber(data.marketCap / 1e9)} miljarder ${data.currency}` : "okänt";
  const { peers } = await structuredGenerate({
    schema: PEER_GEMINI_SCHEMA,
    zodSchema: PeerSchema,
    // Deterministic, so the same company gets the same peers (the choice is also cached for a day).
    temperature: 0,
    timeoutMs: 25_000,
    systemInstruction: SYSTEM_INSTRUCTION,
    parts: [
      {
        text: [
          `Target company: ${data.companyName}${data.ticker ? ` (${data.ticker})` : ""}`,
          `Sector: ${data.sector ?? "unknown"}`,
          `Industry: ${data.industry ?? "unknown"}`,
          `Market capitalization: ${marketCap}`,
          `Listed in: ${data.hasMarketPrice ? (data.market === "SE" ? "Sweden (Nasdaq Stockholm)" : "USA") : "unlisted (valued from its annual reports)"}`,
        ].join("\n"),
      },
    ],
  });

  // Drop the target and duplicates in case the model ignores the instructions.
  const seen = new Set([data.ticker.toUpperCase()]);
  const unique: PeerCompany[] = [];
  for (const peer of peers) {
    const ticker = peer.ticker.trim().toUpperCase();
    if (seen.has(ticker)) continue;
    seen.add(ticker);
    unique.push({ ...peer, ticker, resolved: false });
  }
  return unique.slice(0, PEER_COUNT);
}
