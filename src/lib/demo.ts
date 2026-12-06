// Demo mode: without API keys the app serves analyses recorded from real
// runs (src/demo/*.json, refreshed with `npm run record-demo`), so anyone can
// try it straight after cloning, with no accounts or keys.

import type { AnalysisEvent, AnalysisText, CompanyAnalysis, PeerCompany } from "@/lib/types";
import aapl from "@/demo/aapl.json";
import cat from "@/demo/cat.json";
import volvB from "@/demo/volv-b.st.json";

export interface DemoSnapshot extends CompanyAnalysis {
  recordedAt: string;
  peers: PeerCompany[];
  analysis: AnalysisText | null;
}

const SNAPSHOTS = [volvB, aapl, cat] as unknown as DemoSnapshot[];

export const DEMO_TICKERS = SNAPSHOTS.map((s) => s.data.ticker);

/** On when asked for explicitly, or when the keys for live data and AI are missing. */
export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === "1" || !process.env.FMP_API_KEY || !process.env.GEMINI_API_KEY;
}

export function findSnapshot(ticker: string): DemoSnapshot | undefined {
  const wanted = ticker.trim().toUpperCase();
  return SNAPSHOTS.find((s) => s.data.ticker === wanted);
}

export async function* demoEvents(snapshot: DemoSnapshot): AsyncGenerator<AnalysisEvent> {
  // structuredClone: the page may adjust what it receives, the bundled snapshot must stay intact.
  const { data, assumptions, recordedAt, peers, analysis } = structuredClone(snapshot);
  yield { type: "company", data, assumptions, recordedAt };
  yield { type: "peers", peers };
  yield analysis ? { type: "analysis", analysis } : { type: "analysisError", error: "Ingen analys sparades i demot." };
}

/** Demo search: matches the bundled companies by ticker or name. */
export function searchSnapshots(query: string) {
  const q = query.trim().toLowerCase();
  return SNAPSHOTS.filter((s) => s.data.ticker.toLowerCase().includes(q) || s.data.companyName.toLowerCase().includes(q));
}
