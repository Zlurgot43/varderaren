// Fetches market data for the AI-selected peers and derives the multiples
// the relative valuation uses.

import type { FinancialData, PeerCompany } from "@/lib/types";
import { errorMessage } from "@/lib/errors";
import { fetchPeerSnapshot } from "@/lib/providers/resolve";

/** Peers the relative valuation aims for. */
export const PEERS_WANTED = 4;

function multiples(peer: FinancialData): Pick<PeerCompany, "pe" | "evEbitda" | "ps"> {
  const { price, epsTtm, ebitdaTtm, marketCap, revenuePerShare } = peer;
  const enterpriseValue = marketCap != null ? marketCap + (peer.totalDebt ?? 0) - (peer.totalCash ?? 0) : null;
  return {
    pe: epsTtm != null && epsTtm > 0 && price > 0 ? price / epsTtm : null,
    evEbitda: enterpriseValue != null && ebitdaTtm != null && ebitdaTtm > 0 ? enterpriseValue / ebitdaTtm : null,
    ps: revenuePerShare != null && revenuePerShare > 0 && price > 0 ? price / revenuePerShare : null,
  };
}

async function resolvePeer(peer: PeerCompany): Promise<PeerCompany> {
  try {
    return { ...peer, resolved: true, ...multiples(await fetchPeerSnapshot(peer.ticker)) };
  } catch (err) {
    return { ...peer, resolved: false, unresolvedReason: errorMessage(err) };
  }
}

/**
 * Resolves candidates in ranked order until PEERS_WANTED have data: the
 * first batch in parallel, then only as many more as are still missing, so
 * the usual case costs no extra API calls. Never throws; candidates that
 * fail are returned with the reason.
 */
export async function resolvePeers(candidates: PeerCompany[]): Promise<PeerCompany[]> {
  const attempted: PeerCompany[] = [];
  let next = 0;
  while (next < candidates.length) {
    const missing = PEERS_WANTED - attempted.filter((p) => p.resolved).length;
    if (missing <= 0) break;
    const batch = candidates.slice(next, next + missing);
    next += batch.length;
    attempted.push(...(await Promise.all(batch.map(resolvePeer))));
  }
  return attempted;
}
