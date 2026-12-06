"use client";

import { useEffect, useRef, useState } from "react";
import { niceTicks, type ChartPoint, type ChartSeriesData } from "@/lib/chartData";
import { formatCompact, formatPlainPercent } from "@/lib/format";
import { Card } from "@/components/ui";

export interface ChartSeries {
  label: string;
  /** A chart color token, e.g. "var(--color-chart-1)". */
  color: string;
  data: ChartSeriesData;
}

const HEIGHT = 240;
const PAD = { top: 12, right: 12, bottom: 26, left: 52 };

/** Tracks an element's width so the chart is drawn in real pixels and text stays legible at any size. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

export default function FinancialChart({ title, unit, series }: { title: string; unit: string; series: ChartSeries[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();

  const points = series.flatMap((s) => [...s.data.historical, ...s.data.projected]);
  const years = [...new Set(points.map((p) => p.year))].sort();
  const values = points.map((p) => p.value);
  const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values), 4);
  const [low, high] = [ticks[0], ticks[ticks.length - 1]];
  const firstForecastYear = series[0]?.data.projected[1]?.year;

  const plotWidth = Math.max(width - PAD.left - PAD.right, 1);
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const step = years.length > 1 ? plotWidth / (years.length - 1) : 0;
  const x = (year: string) => PAD.left + years.indexOf(year) * step;
  const y = (value: number) => PAD.top + plotHeight - ((value - low) / (high - low || 1)) * plotHeight;
  const path = (line: ChartPoint[]) => line.map((p, i) => `${i ? "L" : "M"}${x(p.year).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
  // Thin out year labels on narrow charts.
  const labelEvery = Math.ceil(years.length / Math.max(Math.floor(plotWidth / 44), 1));

  return (
    <Card className="p-4 sm:p-5">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        <span className="text-xs text-faint">{unit}</span>
      </div>

      <div ref={ref} style={{ height: HEIGHT }}>
        {width > 0 && (
          <svg width={width} height={HEIGHT} role="img" aria-label={`${title}, historik och prognos`}>
            {firstForecastYear && (
              <rect
                x={x(firstForecastYear) - step / 2}
                y={PAD.top}
                width={PAD.left + plotWidth - x(firstForecastYear) + step / 2}
                height={plotHeight}
                fill="var(--color-sunken)"
              />
            )}
            {ticks.map((tick) => (
              <g key={tick}>
                <line
                  x1={PAD.left}
                  x2={PAD.left + plotWidth}
                  y1={y(tick)}
                  y2={y(tick)}
                  stroke={tick === 0 ? "var(--color-chart-axis)" : "var(--color-chart-grid)"}
                />
                <text x={PAD.left - 8} y={y(tick)} textAnchor="end" dominantBaseline="middle" fontSize={11} fill="var(--color-faint)">
                  {formatCompact(tick)}
                </text>
              </g>
            ))}
            {years.map((year, i) =>
              i % labelEvery === 0 || i === years.length - 1 ? (
                <text key={year} x={x(year)} y={HEIGHT - 6} textAnchor="middle" fontSize={11} fill="var(--color-faint)">
                  {year}
                </text>
              ) : null,
            )}
            {series.map((s) => (
              <g key={s.label} stroke={s.color} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round">
                <path d={path(s.data.historical)} />
                <path d={path(s.data.projected)} strokeDasharray="5 4" opacity={0.7} />
                {s.data.historical.map((p) => (
                  <circle key={p.year} cx={x(p.year)} cy={y(p.value)} r={3.5} fill={s.color} stroke="var(--color-surface)">
                    <title>{`${s.label} ${p.year}: ${formatCompact(p.value)}`}</title>
                  </circle>
                ))}
                {s.data.projected.slice(1).map((p) => (
                  <circle key={p.year} cx={x(p.year)} cy={y(p.value)} r={3} fill="var(--color-surface)">
                    <title>{`${s.label} ${p.year} (prognos): ${formatCompact(p.value)}`}</title>
                  </circle>
                ))}
              </g>
            ))}
          </svg>
        )}
      </div>

      <ul className="mt-2 space-y-1 text-xs text-muted">
        {series.map((s) => (
          <li key={s.label} className="flex items-start gap-2">
            <span className="mt-1 inline-block size-2 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
            <span>
              {s.label}: prognos {formatPlainPercent(s.data.growth)} år 1, avtagande ({s.data.growthSource})
            </span>
          </li>
        ))}
      </ul>

      <details className="mt-3 text-xs">
        <summary className="cursor-pointer font-medium text-accent select-none">Visa som tabell</summary>
        <ChartTable title={title} years={years} series={series} />
      </details>
    </Card>
  );
}

/** The chart's numbers as a table, for screen readers and anyone who wants exact values. */
function ChartTable({ title, years, series }: { title: string; years: string[]; series: ChartSeries[] }) {
  const valueAt = (s: ChartSeries, year: string) =>
    (s.data.historical.find((p) => p.year === year) ?? s.data.projected.find((p) => p.year === year))?.value;
  const isForecast = (year: string) => series.every((s) => !s.data.historical.some((p) => p.year === year));

  return (
    <div className="mt-2 overflow-x-auto">
      <table className="num w-full text-right">
        <caption className="sr-only">{title}</caption>
        <thead>
          <tr className="border-b text-faint">
            <th scope="col" className="py-1.5 text-left font-medium">
              År
            </th>
            {series.map((s) => (
              <th key={s.label} scope="col" className="py-1.5 pl-3 font-medium">
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {years.map((year) => (
            <tr key={year} className={isForecast(year) ? "text-faint" : ""}>
              <th scope="row" className="py-1 text-left font-normal">
                {year}
                {isForecast(year) && " (prognos)"}
              </th>
              {series.map((s) => {
                const value = valueAt(s, year);
                return (
                  <td key={s.label} className="py-1 pl-3">
                    {value != null ? formatCompact(value) : "—"}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
