import type { FinancialData, ValuationResult } from "@/lib/types";
import { formatMultiple, formatNumber, formatPlainPercent } from "@/lib/format";
import { Card } from "@/components/ui";

export default function KeyMetrics({ data, valuation }: { data: FinancialData; valuation: ValuationResult }) {
  const pe = data.hasMarketPrice && data.epsTtm != null && data.epsTtm > 0 ? data.price / data.epsTtm : null;
  const metrics = [
    ...(data.hasMarketPrice ? [{ label: "P/E-tal", value: formatMultiple(pe) }] : []),
    { label: "ROE", value: formatPlainPercent(data.roe) },
    { label: "Nettomarginal", value: formatPlainPercent(data.netMargin) },
    { label: "Vinsttillväxt år 1", value: formatPlainPercent(valuation.epsGrowth?.rate) },
    { label: "Beta", value: formatNumber(data.beta, 2) },
  ];

  const odd = metrics.length % 2 === 1;
  return (
    <dl className={`grid grid-cols-2 gap-3 ${odd ? "sm:grid-cols-3 md:grid-cols-5" : "sm:grid-cols-4"}`}>
      {metrics.map(({ label, value }) => (
        <Card key={label} className={`px-4 py-3 ${odd ? "last:max-sm:col-span-2" : ""}`}>
          <dt className="text-xs font-medium tracking-wide text-faint uppercase">{label}</dt>
          <dd className="num mt-1 text-xl font-semibold">{value}</dd>
        </Card>
      ))}
    </dl>
  );
}
