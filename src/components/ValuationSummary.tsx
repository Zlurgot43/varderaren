import type { FinancialData, MarketExpectation, ValuationResult } from "@/lib/types";
import { formatCurrency, formatPercent, formatPlainPercent as pct, formatValue } from "@/lib/format";
import { Card, SignalBadge, changeTone } from "@/components/ui";
import ValuationRange from "@/components/ValuationRange";

/** Ten-year growth rates closer than this count as "in line". */
const IN_LINE = 0.015;

/**
 * Chan, Karceski & Lakonishok (2003): only about one company in ten grows
 * more than 18 % a year over ten years. Shown when the price needs
 * growth in that territory.
 */
const BASE_RATE_THRESHOLD = 0.15;

function MarketExpectationNote({ expectation, currency }: { expectation: MarketExpectation; currency: string }) {
  const { impliedCagr, modelCagr, eps, impliedEps } = expectation;
  const money = (value: number) => formatCurrency(value, currency);
  const verdict =
    impliedCagr > modelCagr + IN_LINE
      ? "Marknaden räknar alltså med snabbare tillväxt än modellerna."
      : impliedCagr < modelCagr - IN_LINE
        ? "Marknaden räknar alltså med långsammare tillväxt än modellerna."
        : "Kursen ligger alltså i linje med modellernas antagande.";

  return (
    <div className="rounded-lg bg-sunken px-4 py-3 text-sm leading-relaxed">
      <p className="font-medium">Vad prisar marknaden in?</p>
      <p className="mt-1 text-muted">
        För att motivera dagens kurs behöver vinsten per aktie växa med i snitt{" "}
        <strong className="num text-fg">{pct(impliedCagr)}</strong> per år i tio år, från{" "}
        <span className="num">{money(eps)}</span> till <span className="num">{money(impliedEps)}</span> (omvänd
        DCF). Modellerna räknar med i snitt <strong className="num text-fg">{pct(modelCagr)}</strong> per år. {verdict}
      </p>
      {impliedCagr >= BASE_RATE_THRESHOLD && (
        <p className="mt-2 text-muted">
          Som referens har bara omkring vart tionde bolag vuxit mer än 18 % per år under tio år (Chan, Karceski &
          Lakonishok, 2003).
        </p>
      )}
    </div>
  );
}

export default function ValuationSummary({
  data,
  valuation,
  adjusted,
  peersPending,
}: {
  data: FinancialData;
  valuation: ValuationResult;
  /** True while the sensitivity sliders are away from the base case. */
  adjusted: boolean;
  /** True until the peer companies have arrived; the consensus then still lacks the relative valuation. */
  peersPending: boolean;
}) {
  const { consensus, expectation, profile } = valuation;
  const modelCount = consensus.includedModels.length;
  const range = consensus.range;
  const spread =
    range && consensus.fairValue ? (range.high - range.low) / 2 / consensus.fairValue : null;

  return (
    <Card className="space-y-6 p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="flex flex-wrap items-center gap-2 text-xs font-semibold tracking-wider text-faint uppercase">
            {data.hasMarketPrice ? "Konsensus fair value" : "Uppskattat värde per aktie"}
            {adjusted && (
              <span className="rounded-full bg-accent-soft px-2 py-0.5 tracking-normal text-accent-strong normal-case">
                justerat scenario
              </span>
            )}
            {peersPending && (
              <span className="rounded-full bg-sunken px-2 py-0.5 tracking-normal text-muted normal-case">
                väntar på jämförelsebolag
              </span>
            )}
          </p>
          <p className="num mt-1 text-4xl font-semibold tracking-tight sm:text-5xl">
            {consensus.fairValue != null ? `≈ ${formatValue(consensus.fairValue, data.currency)}` : "—"}
          </p>
          <p className="mt-2 text-sm text-muted">
            Viktat snitt av {modelCount} {modelCount === 1 ? "modell" : "modeller"}
            {range && modelCount > 1 && (
              <>
                {" "}
                som spänner <span className="num">{formatValue(range.low, data.currency)}</span>–
                <span className="num">{formatValue(range.high, data.currency)}</span>
                {spread != null && ` (±${pct(spread, 0)})`}
              </>
            )}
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
              {formatPercent(consensus.upsidePct, 0)}
            </span>
            <SignalBadge signal={consensus.signal} />
          </div>
        )}
      </div>

      {profile.note && (
        <p className="rounded-lg border border-caution/30 bg-caution-soft px-4 py-3 text-sm leading-relaxed text-fg">
          {profile.note}
        </p>
      )}

      <ValuationRange data={data} models={valuation.models} consensus={consensus} />
      {expectation && <MarketExpectationNote expectation={expectation} currency={data.currency} />}
    </Card>
  );
}
