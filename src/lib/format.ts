// Swedish number formatting, used by both the UI and the valuation engine's
// explanatory notes so every figure reads the same way ("18,7 %", "−3,2 %",
// "1 234,50 kr").

const LOCALE = "sv-SE";
const formatters = new Map<string, Intl.NumberFormat>();

function formatter(options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = JSON.stringify(options);
  let cached = formatters.get(key);
  if (!cached) {
    cached = new Intl.NumberFormat(LOCALE, options);
    formatters.set(key, cached);
  }
  return cached;
}

function isFiniteNumber(value: number | null | undefined): value is number {
  return value != null && Number.isFinite(value);
}

const MISSING = "—";

export function formatCurrency(value: number | null | undefined, currency: string, digits = 2): string {
  if (!isFiniteNumber(value)) return MISSING;
  try {
    return formatter({ style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
  } catch {
    // Unknown ISO code (e.g. a misread currency in an uploaded report).
    return `${formatNumber(value, digits)} ${currency}`;
  }
}

/**
 * A value per share at the precision a valuation can support: whole units
 * from 100 up ("1 234 kr", "345 kr"), then one or two decimals.
 */
export function formatValue(value: number | null | undefined, currency: string): string {
  if (!isFiniteNumber(value)) return MISSING;
  const abs = Math.abs(value);
  return formatCurrency(value, currency, abs >= 100 ? 0 : abs >= 10 ? 1 : 2);
}

export function formatNumber(value: number | null | undefined, digits = 1): string {
  if (!isFiniteNumber(value)) return MISSING;
  return formatter({ minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
}

/** Signed percentage of a decimal: 0.187 → "+18,7 %". */
export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (!isFiniteNumber(value)) return MISSING;
  return formatter({
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: "exceptZero",
  }).format(value);
}

/** Unsigned percentage of a decimal: 0.187 → "18,7 %". */
export function formatPlainPercent(value: number | null | undefined, digits = 1): string {
  if (!isFiniteNumber(value)) return MISSING;
  return formatter({ style: "percent", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
}

/** Valuation multiple: 25.07 → "25,1x". */
export function formatMultiple(value: number | null | undefined, digits = 1): string {
  return isFiniteNumber(value) ? `${formatNumber(value, digits)}x` : MISSING;
}

/** Signed change in percentage points: 2 → "+2,0 %-enheter". */
export function formatPointChange(points: number): string {
  const number = formatter({ minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" }).format(points);
  return `${number} %-enheter`;
}

/**
 * Short form for chart axes: 1.25e9 → "1,3 md", 4.2e7 → "42,0 mn".
 * Swedish has no safe word for 10^12 ("biljon" means 10^12 in Swedish but
 * reads as "billion"), so large values stay in "md" (miljarder).
 */
export function formatCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${formatNumber(value / 1e9, abs >= 1e11 ? 0 : 1)} md`;
  if (abs >= 1e6) return `${formatNumber(value / 1e6, abs >= 1e8 ? 0 : 1)} mn`;
  if (abs >= 1e3) return `${formatNumber(value / 1e3, 0)} k`;
  return formatNumber(value, abs >= 10 || value === 0 ? 0 : 1);
}
