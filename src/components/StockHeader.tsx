import type { FinancialData } from "@/lib/types";
import { formatCurrency, formatPercent } from "@/lib/format";
import { changeTone } from "@/components/ui";

const EXCHANGE = { US: "USA", SE: "Stockholmsbörsen" } as const;

export default function StockHeader({ data }: { data: FinancialData }) {
  const change = data.priceChangePct != null ? data.priceChangePct / 100 : null;
  const classification = [data.sector, data.industry].filter(Boolean).join(" · ") || "Sektor okänd";

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{data.companyName}</h1>
          {data.ticker && <span className="num rounded-md bg-sunken px-2 py-0.5 text-sm text-muted">{data.ticker}</span>}
        </div>
        <p className="mt-1 text-sm text-faint">
          {classification} · {data.hasMarketPrice ? EXCHANGE[data.market] : "Värderat utifrån uppladdade rapporter"}
        </p>
      </div>
      {data.hasMarketPrice && (
        <div className="sm:text-right">
          <p className="num text-2xl font-semibold">{formatCurrency(data.price, data.currency)}</p>
          {change != null && <p className={`num text-sm font-medium ${changeTone(change)}`}>{formatPercent(change, 2)} idag</p>}
        </div>
      )}
    </div>
  );
}
