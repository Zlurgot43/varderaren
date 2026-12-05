import type { FinancialData, ValuationAssumptions, ValuationResult } from "@/lib/types";
import { formatCurrency, formatPercent, formatPlainPercent as pct } from "@/lib/format";
import { Card, SignalBadge, changeTone } from "@/components/ui";
import ValuationRange from "@/components/ValuationRange";

/** Differences smaller than this (in growth rate) count as "in line". */
const IN_LINE = 0.02;

function MarketExpectation({ valuation, assumptions }: { valuation: ValuationResult; assumptions: ValuationAssumptions }) {
  const { impliedEpsGrowth: implied, epsGrowth: assumed } = valuation;
  if (implied == null || assumed == null) return null;

  const verdict =
    implied > assumed.rate + IN_LINE
      ? "Marknaden räknar alltså med snabbare tillväxt än modellerna."
      : implied < assumed.rate - IN_LINE
        ? "Marknaden räknar alltså med långsammare tillväxt än modellerna."
        : "Kursen ligger alltså i linje med modellernas tillväxtantagande.";

  return (
    <div className="rounded-lg bg-sunken px-4 py-3 text-sm leading-relaxed">
      <p className="font-medium">Vad prisar marknaden in?</p>
      <p className="mt-1 text-muted">
        Dagens kurs motsvarar en vinsttillväxt på <strong className="num text-fg">{pct(implied)}</strong> år 1, som
        avtar till {pct(assumptions.terminalGrowth)} över tio år (omvänd DCF). Modellerna utgår från{" "}
        <strong className="num text-fg">{pct(assumed.rate)}</strong> ({assumed.source}). {verdict}
      </p>
    </div>
  );
}

export default function ValuationSummary({
  data,
  valuation,
  assumptions,
  adjusted,
}: {
  data: FinancialData;
  valuation: ValuationResult;
  assumptions: ValuationAssumptions;
  /** True while the sensitivity sliders are away from the base case. */
  adjusted: boolean;
}) {
  const { consensus } = valuation;
  const modelCount = consensus.includedModels.length;

  return (
    <Card className="space-y-6 p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-xs font-semibold tracking-wider text-faint uppercase">
            {data.hasMarketPrice ? "Konsensus fair value" : "Uppskattat värde per aktie"}
            {adjusted && (
              <span className="rounded-full bg-accent-soft px-2 py-0.5 tracking-normal text-accent-strong normal-case">
                justerat scenario
              </span>
            )}
          </p>
          <p className="num mt-1 text-4xl font-semibold tracking-tight sm:text-5xl">
            {formatCurrency(consensus.fairValue, data.currency)}
          </p>
          <p className="mt-2 text-sm text-muted">
            Viktat snitt av {modelCount} {modelCount === 1 ? "modell" : "modeller"}
            {data.hasMarketPrice ? (
              <>
                {" "}
                · aktiekurs <span className="num">{formatCurrency(data.price, data.currency)}</span>
              </>
            ) : (
              ". Ingen aktiekurs finns att jämföra med."
            )}
          </p>
        </div>
        {data.hasMarketPrice && consensus.upsidePct != null && (
          <div className="flex items-center gap-3 sm:flex-col sm:items-end sm:gap-2">
            <span className={`num text-3xl font-semibold ${changeTone(consensus.upsidePct)}`}>
              {formatPercent(consensus.upsidePct)}
            </span>
            <SignalBadge signal={consensus.signal} />
          </div>
        )}
      </div>

      <ValuationRange data={data} models={valuation.models} consensus={consensus} />
      <MarketExpectation valuation={valuation} assumptions={assumptions} />
    </Card>
  );
}
