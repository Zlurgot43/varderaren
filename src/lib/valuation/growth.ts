// Growth assumptions.
//
// Each model asks for the growth of the driver it actually discounts:
// earnings for the EPS-based models, EBITDA for the EBITDA multiple, and so
// on. The drivers genuinely diverge — a company that buys back stock grows
// EPS faster than revenue — so one shared "growth" number would bias every
// model built on the others.
//
// Earnings, EBITDA and cash-flow growth come from analyst forecasts. Without
// one, every driver follows the company's historical revenue growth: Chan,
// Karceski & Lakonishok (2003) find some persistence in sales growth but
// essentially none in earnings growth, so a past earnings CAGR is close to
// noise as a forecast. Providers therefore only set revenueGrowth from history.

import type { FinancialData, GrowthEstimate, GrowthField, ValuationAssumptions } from "@/lib/types";
import { clamp } from "@/lib/valuation/assumptions";

export type GrowthDriver = "revenue" | "earnings" | "ebitda" | "fcf";

const FIELD: Record<GrowthDriver, GrowthField> = {
  revenue: "revenueGrowth",
  earnings: "epsGrowth",
  ebitda: "ebitdaGrowth",
  fcf: "fcfGrowth",
};

const LABEL: Record<GrowthDriver, string> = {
  revenue: "intäktstillväxt",
  earnings: "vinsttillväxt per aktie",
  ebitda: "EBITDA-tillväxt",
  fcf: "tillväxt i fritt kassaflöde",
};

/**
 * The closest proxy for a driver without a usable estimate of its own. Free
 * cash flow has no analyst estimate in the data source, and EBITDA tracks
 * the same operating cash generation. EPS falls back to EBITDA as well when
 * the two contradict each other (see EPS_CONTRADICTION).
 */
const PROXY: Partial<Record<GrowthDriver, GrowthDriver>> = {
  fcf: "ebitda",
  earnings: "ebitda",
};

/** EPS can outgrow revenue through buybacks and margin expansion, so it gets a higher ceiling. */
const CEILING: Record<GrowthDriver, number> = { revenue: 0.25, earnings: 0.35, ebitda: 0.25, fcf: 0.25 };
const FLOOR = -0.15;
/** Below this a reported figure is treated as a data error rather than a forecast. */
const IMPLAUSIBLE = -0.3;

/**
 * A forecast EPS decline steeper than `eps` while EBITDA in the same
 * consensus grows faster than `ebitda` is far more likely a stale,
 * thinly-covered estimate than a real expectation; EBITDA growth is used
 * instead.
 */
const EPS_CONTRADICTION = { eps: -0.05, ebitda: 0.03 };

/**
 * Sustainable growth, ROE × retention ratio: the fallback when there is
 * neither a forecast nor a revenue history. Capped at
 * 7 %, because from a single snapshot the formula can't tell a durable
 * competitive advantage from an ordinary capital structure.
 */
function sustainableGrowth(data: FinancialData): number | null {
  if (data.roe == null || !Number.isFinite(data.roe) || data.payoutRatio == null) return null;
  const g = data.roe * (1 - clamp(data.payoutRatio, 0, 1));
  return Number.isFinite(g) ? clamp(g, 0.005, 0.07) : null;
}

function reported(driver: GrowthDriver, requested: GrowthDriver, data: FinancialData): GrowthEstimate | null {
  const raw = data[FIELD[driver]];
  if (raw == null || !Number.isFinite(raw) || raw <= IMPLAUSIBLE) return null;
  const basis = data.growthBasis?.[FIELD[driver]] ?? "rapporterad";
  const source = driver === requested ? `${LABEL[driver]}, ${basis}` : `approximerad med ${LABEL[driver]}, ${basis}`;
  return { rate: clamp(raw, FLOOR, CEILING[driver]), source };
}

function baseGrowth(driver: GrowthDriver, data: FinancialData, assumptions: ValuationAssumptions): GrowthEstimate {
  const direct = reported(driver, driver, data);
  const proxyDriver = PROXY[driver];
  const proxy = proxyDriver ? reported(proxyDriver, driver, data) : null;

  if (direct) {
    const contradicted =
      driver === "earnings" && direct.rate < EPS_CONTRADICTION.eps && proxy != null && proxy.rate > EPS_CONTRADICTION.ebitda;
    return contradicted ? proxy : direct;
  }
  if (proxy) return proxy;

  if (driver !== "revenue") {
    const revenue = reported("revenue", driver, data);
    if (revenue) return revenue;
  }

  const sustainable = sustainableGrowth(data);
  if (sustainable != null) {
    return { rate: sustainable, source: "hållbar tillväxttakt (ROE × återinvesteringsgrad)" };
  }
  return { rate: assumptions.terminalGrowth + 0.01, source: "schablonantagande (data saknas)" };
}

/**
 * Near-term annual growth for `driver`. `deltaPp` is the sensitivity
 * slider: it moves every model's growth by the same number of percentage
 * points and is deliberately applied after the clamps above, since it
 * represents the user overriding the estimate.
 */
export function growthFor(
  driver: GrowthDriver,
  data: FinancialData,
  assumptions: ValuationAssumptions,
  deltaPp = 0,
): GrowthEstimate {
  const estimate = baseGrowth(driver, data, assumptions);
  return deltaPp === 0 ? estimate : { ...estimate, rate: clamp(estimate.rate + deltaPp / 100, -0.5, 1) };
}
