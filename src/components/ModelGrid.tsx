import type { ModelResult } from "@/lib/types";
import { formatCurrency, formatPercent, formatPlainPercent } from "@/lib/format";
import { Card, SectionHeading, SignalBadge, changeTone } from "@/components/ui";

function ModelCard({ model, currency, hasMarketPrice }: { model: ModelResult; currency: string; hasMarketPrice: boolean }) {
  return (
    <Card className={`flex flex-col gap-3 p-5 ${model.isReference ? "bg-sunken shadow-none" : ""}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-medium">{model.label}</h3>
          <p className="mt-0.5 text-xs text-faint">
            {model.isReference ? "Referens, ingen vikt" : `Vikt i konsensus ${formatPlainPercent(model.normalizedWeight, 0)}`}
          </p>
        </div>
        {!model.isReference && <SignalBadge signal={model.signal} />}
      </div>

      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-xs text-faint">{hasMarketPrice ? "Riktkurs" : "Värde per aktie"}</p>
          <p className="num text-xl font-semibold">{formatCurrency(model.fairValue, currency)}</p>
        </div>
        {model.upsidePct != null && (
          <p className={`num text-sm font-medium ${changeTone(model.upsidePct)}`}>{formatPercent(model.upsidePct)}</p>
        )}
      </div>

      <p className="text-sm leading-relaxed text-muted">{model.methodology}</p>
      {model.inputsNote && <p className="text-xs leading-relaxed text-faint">{model.inputsNote}</p>}
      {model.referenceReason && <p className="text-xs leading-relaxed text-faint">{model.referenceReason}</p>}
    </Card>
  );
}

export default function ModelGrid({
  models,
  currency,
  hasMarketPrice,
}: {
  models: ModelResult[];
  currency: string;
  hasMarketPrice: boolean;
}) {
  const computed = models.filter((m) => !m.excluded);
  const excluded = models.filter((m) => m.excluded);

  return (
    <section>
      <SectionHeading aside={hasMarketPrice ? "KÖPVÄRD över +15 %, DYR under −15 % mot kursen" : undefined}>
        Värderingsmodeller
      </SectionHeading>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {computed.map((model) => (
          <ModelCard key={model.id} model={model} currency={currency} hasMarketPrice={hasMarketPrice} />
        ))}
      </div>
      {excluded.length > 0 && (
        <div className="mt-4 rounded-xl border border-dashed px-5 py-4">
          <p className="text-sm font-medium">Ej beräknade</p>
          <ul className="mt-2 space-y-1.5 text-sm text-muted">
            {excluded.map((model) => (
              <li key={model.id}>
                <span className="text-fg">{model.label}:</span> {model.excludedReason}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
