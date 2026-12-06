import type { ConsensusResult, FinancialData, ModelResult, Signal } from "@/lib/types";
import { formatCurrency, formatNumber, formatPlainPercent } from "@/lib/format";
import { niceTicks } from "@/lib/chartData";

// A "football field": every model's fair value on one axis, drawn as a bar
// from the share price (or, without a price, from the consensus), so the
// spread between methods and their distance from the market is visible at
// a glance.

const TONE: Record<Signal, string> = { KÖPVÄRD: "bg-positive", NEUTRAL: "bg-caution", DYR: "bg-negative" };

interface Row {
  key: string;
  label: string;
  detail: string;
  value: number;
  /** Optional range drawn instead of a bar from the anchor (analyst targets). */
  range?: [number, number];
  tone: string;
  emphasis?: boolean;
}

export default function ValuationRange({
  data,
  models,
  consensus,
}: {
  data: FinancialData;
  models: ModelResult[];
  consensus: ConsensusResult;
}) {
  const anchor = data.hasMarketPrice ? data.price : consensus.fairValue;
  if (anchor == null || consensus.fairValue == null) return null;

  const rows: Row[] = models
    .filter((m): m is ModelResult & { fairValue: number } => m.fairValue != null)
    .map((m) => ({
      key: m.id,
      label: m.label,
      detail: m.isReference ? "referens" : formatPlainPercent(m.normalizedWeight, 0),
      value: m.fairValue,
      tone: m.isReference ? "bg-faint" : data.hasMarketPrice && m.signal ? TONE[m.signal] : "bg-chart-1",
    }));
  rows.push({ key: "consensus", label: "Viktad konsensus", detail: "", value: consensus.fairValue, tone: "bg-accent", emphasis: true });
  const target = data.analystPriceTarget;
  if (target) {
    rows.push({ key: "analysts", label: "Analytikernas riktkurser", detail: "", value: target.median, range: [target.low, target.high], tone: "bg-muted" });
  }

  const values = rows.flatMap((r) => [r.value, ...(r.range ?? [])]).concat(anchor);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = (max - min) * 0.05 || Math.abs(max) * 0.1 || 1;
  const ticks = niceTicks(min - pad, max + pad, 4);
  const [start, end] = [ticks[0], ticks[ticks.length - 1]];
  const x = (value: number) => `${((value - start) / (end - start)) * 100}%`;
  const span = (a: number, b: number) => ({ left: x(Math.min(a, b)), width: `${(Math.abs(b - a) / (end - start)) * 100}%` });
  const money = (value: number) => formatCurrency(value, data.currency, 0);

  // Phones put each label on its own line above the bar, so the bars get the full width.
  const grid = "grid grid-cols-[minmax(0,1fr)_4.5rem] gap-x-3 sm:grid-cols-[12rem_minmax(0,1fr)_5.5rem]";

  return (
    <figure>
      <figcaption className="mb-2 flex items-center justify-between gap-3 text-xs text-muted">
        <span>Värde per aktie, {data.currency}</span>
        <span className="flex items-center gap-2">
          <span className="inline-block h-3 w-0.5 bg-fg" aria-hidden="true" />
          {data.hasMarketPrice ? `Aktiekurs ${money(anchor)}` : `Konsensus ${money(anchor)}`}
        </span>
      </figcaption>
      <div>
        {rows.map((row) => (
          <div key={row.key} className={`${grid} items-center ${row.emphasis ? "mt-1 border-t pt-1" : ""}`}>
            <div
              className={`col-span-2 truncate pt-1.5 text-xs sm:col-span-1 sm:pt-0 sm:text-sm ${row.emphasis ? "font-semibold" : ""}`}
              title={row.label}
            >
              {row.label}
              {row.detail && <span className="num ml-1.5 text-[11px] text-faint">{row.detail}</span>}
            </div>
            <div className="relative h-6 sm:h-8" aria-hidden="true">
              {ticks.map((tick) => (
                <span key={tick} className="absolute inset-y-0 w-px bg-chart-grid" style={{ left: x(tick) }} />
              ))}
              <span className="absolute inset-y-0 z-10 w-0.5 -translate-x-1/2 bg-fg" style={{ left: x(anchor) }} />
              <span
                className={`absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full opacity-35 ${row.range ? "bg-muted" : row.tone}`}
                style={row.range ? span(...row.range) : span(anchor, row.value)}
              />
              <span
                className={`absolute top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface ${row.tone} ${row.emphasis ? "size-3.5" : "size-3"}`}
                style={{ left: x(row.value) }}
              />
            </div>
            <div className={`num text-right text-xs sm:text-sm ${row.emphasis ? "font-semibold" : "text-muted"}`}>
              {money(row.value)}
            </div>
          </div>
        ))}
        <div className={grid} aria-hidden="true">
          <div className="hidden sm:block" />
          <div className="relative h-5">
            {ticks.map((tick, i) => (
              <span
                key={tick}
                className={`num absolute top-1 text-[11px] text-faint ${i % 2 ? "max-sm:hidden" : ""} ${
                  i === 0 ? "" : i === ticks.length - 1 ? "-translate-x-full" : "-translate-x-1/2"
                }`}
                style={{ left: x(tick) }}
              >
                {formatNumber(tick, 0)}
              </span>
            ))}
          </div>
        </div>
      </div>
    </figure>
  );
}
