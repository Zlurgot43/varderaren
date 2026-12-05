import { beforeEach, describe, expect, it, vi } from "vitest";
import { company, peer } from "@/test/fixtures";
import { fetchPeerSnapshot } from "@/lib/providers/resolve";
import { PEERS_WANTED, resolvePeers } from "@/lib/providers/peers";

vi.mock("@/lib/providers/resolve", () => ({ fetchPeerSnapshot: vi.fn() }));
const fetchSnapshot = vi.mocked(fetchPeerSnapshot);

const candidates = ["A", "B", "C", "D", "E", "F"].map((ticker) => peer({ ticker, resolved: false }));

describe("resolvePeers", () => {
  beforeEach(() => fetchSnapshot.mockReset());

  it("stops once enough peers have data", async () => {
    fetchSnapshot.mockResolvedValue(company({ price: 50, epsTtm: 2.5 }));
    const peers = await resolvePeers(candidates);
    expect(peers.map((p) => p.ticker)).toEqual(["A", "B", "C", "D"]);
    expect(fetchSnapshot).toHaveBeenCalledTimes(PEERS_WANTED);
    expect(peers[0].pe).toBeCloseTo(20);
  });

  it("tries further candidates when some can't be priced", async () => {
    fetchSnapshot.mockImplementation(async (ticker) => {
      if (ticker === "B" || ticker === "C") throw new Error("ingår inte i gratisnivån");
      return company();
    });
    const peers = await resolvePeers(candidates);
    expect(peers.filter((p) => p.resolved).map((p) => p.ticker)).toEqual(["A", "D", "E", "F"]);
    expect(peers.find((p) => p.ticker === "B")?.unresolvedReason).toBe("ingår inte i gratisnivån");
    expect(fetchSnapshot).toHaveBeenCalledTimes(6);
  });
});
