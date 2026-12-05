// The analysis pipeline shared by both API routes: market assumptions and
// peers in parallel, then the valuation, then the written analysis. Only the
// company data is required; peers and the AI text degrade gracefully.

import type { AnalyzeResponse, FinancialData, PeerCompany } from "@/lib/types";
import { generateAnalysis } from "@/lib/ai/analysis";
import { identifyPeers } from "@/lib/ai/peers";
import { errorMessage } from "@/lib/errors";
import { resolvePeers } from "@/lib/providers/peers";
import { getAssumptions } from "@/lib/providers/rates";
import { runValuation } from "@/lib/valuation/consensus";

async function findPeers(data: FinancialData): Promise<PeerCompany[]> {
  try {
    return await resolvePeers(await identifyPeers(data));
  } catch (err) {
    data.dataQuality.notes.push(`Jämförelsebolag kunde inte tas fram (${errorMessage(err)}).`);
    return [];
  }
}

export async function analyzeCompany(data: FinancialData): Promise<AnalyzeResponse> {
  const [assumptions, peers] = await Promise.all([getAssumptions(data.market), findPeers(data)]);
  const valuation = runValuation(data, peers, assumptions);

  try {
    const analysis = await generateAnalysis(data, valuation, assumptions);
    return { data, assumptions, peers, valuation, analysis };
  } catch (err) {
    return { data, assumptions, peers, valuation, analysis: null, analysisError: errorMessage(err) };
  }
}
