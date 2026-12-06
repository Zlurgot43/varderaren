import type { FinancialData, ValuationAssumptions } from "@/lib/types";
import { buildSeries } from "@/lib/chartData";
import type { GrowthDriver } from "@/lib/valuation/growth";
import FinancialChart, { type ChartSeries } from "@/components/FinancialChart";
import { SectionHeading } from "@/components/ui";

export default function ChartsSection({
  data,
  assumptions,
  growthDeltaPp,
}: {
  data: FinancialData;
  assumptions: ValuationAssumptions;
  growthDeltaPp: number;
}) {
  const series = (label: string, color: string, driver: GrowthDriver): ChartSeries[] => {
    const built = buildSeries(data, assumptions, driver, growthDeltaPp);
    return built ? [{ label, color, data: built }] : [];
  };

  const topLine = [...series("Omsättning", "var(--color-chart-1)", "revenue"), ...series("EBITDA", "var(--color-chart-2)", "ebitda")];
  const charts = [
    { title: topLine.map((s) => s.label).join(" och "), unit: data.currency, series: topLine },
    { title: "Vinst per aktie", unit: data.currency, series: series("Vinst per aktie", "var(--color-chart-3)", "earnings") },
    { title: "Fritt kassaflöde", unit: data.currency, series: series("Fritt kassaflöde", "var(--color-chart-4)", "fcf") },
  ].filter((chart) => chart.series.length);
  if (!charts.length) return null;

  return (
    <section>
      <SectionHeading aside="Heldragen linje: rapporterat. Streckad: modellens prognos.">
        Historik och prognos
      </SectionHeading>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {charts.map((chart, i) => (
          <div key={chart.title} className={i === 0 && charts.length !== 2 ? "md:col-span-2" : ""}>
            <FinancialChart {...chart} />
          </div>
        ))}
      </div>
    </section>
  );
}
