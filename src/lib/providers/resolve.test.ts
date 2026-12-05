import { describe, expect, it } from "vitest";
import { detectMarket } from "@/lib/providers/resolve";

describe("detectMarket", () => {
  it("routes Stockholm listings to Sweden and plain symbols to the US", () => {
    expect(detectMarket("VOLV-B.ST")).toBe("SE");
    expect(detectMarket(" eric-b.st ")).toBe("SE");
    expect(detectMarket("AAPL")).toBe("US");
    expect(detectMarket("BRK.B")).toBe("US");
  });

  it("rejects other exchanges, which the data sources don't cover", () => {
    expect(detectMarket("005930.KS")).toBeNull();
    expect(detectMarket("SAP.DE")).toBeNull();
  });
});
