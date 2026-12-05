import { describe, expect, it } from "vitest";
import { formatCompact, formatCurrency, formatMultiple, formatPercent, formatPlainPercent } from "@/lib/format";

// Intl separates the % sign and thousands with no-break spaces and uses a real minus sign.
const plain = (text: string) => text.replace(/ /g, " ").replace(/−/g, "-");

describe("Swedish number formatting", () => {
  it("formats percentages with a decimal comma", () => {
    expect(plain(formatPercent(0.187))).toBe("+18,7 %");
    expect(plain(formatPercent(-0.382))).toBe("-38,2 %");
    expect(plain(formatPlainPercent(0.05))).toBe("5,0 %");
  });

  it("formats currency and multiples", () => {
    expect(plain(formatCurrency(1234.5, "SEK"))).toBe("1 234,50 kr");
    expect(formatMultiple(25.07)).toBe("25,1x");
  });

  it("shows a dash for missing values", () => {
    expect(formatPercent(null)).toBe("—");
    expect(formatCurrency(undefined, "USD")).toBe("—");
  });

  it("shortens large numbers for chart axes", () => {
    expect(plain(formatCompact(2e11))).toBe("200 md");
    expect(plain(formatCompact(1.25e9))).toBe("1,3 md");
    expect(plain(formatCompact(4.2e7))).toBe("42,0 mn");
    expect(formatCompact(0)).toBe("0");
  });
});
