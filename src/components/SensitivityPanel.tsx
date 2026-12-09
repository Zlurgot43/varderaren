"use client";

import type { FinancialData, ValuationAssumptions, ValuationResult } from "@/lib/types";
import { formatNumber, formatPlainPercent as pct, formatPointChange } from "@/lib/format";
import { Card } from "@/components/ui";

interface SliderProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  base: string;
  current: string;
  onChange: (value: number) => void;
}

function Slider({ id, label, value, min, max, step, base, current, onChange }: SliderProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <label htmlFor={id} className="text-muted">
          {label}
        </label>
        <span className="num">
          {value === 0 ? (
            <span className="font-medium">{base}</span>
          ) : (
            <>
              <span className="text-faint line-through">{base}</span> <span className="font-medium">{current}</span>
            </>
          )}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-valuetext={`${formatPointChange(value)}: ${current}`}
        className="accent-accent"
      />
      <div className="num flex justify-between text-[11px] text-faint" aria-hidden="true">
        <span>{formatNumber(min, 0)}</span>
        <span className={value === 0 ? "" : "font-medium text-fg"}>{value === 0 ? "basscenario" : formatPointChange(value)}</span>
        <span>+{formatNumber(max, 0)}</span>
      </div>
    </div>
  );
}

export default function SensitivityPanel({
  data,
  assumptions,
  base,
  current,
  growthDeltaPp,
  discountDeltaPp,
  onChange,
}: {
  data: FinancialData;
  assumptions: ValuationAssumptions;
  base: ValuationResult;
  current: ValuationResult;
  growthDeltaPp: number;
  discountDeltaPp: number;
  onChange: (growthDeltaPp: number, discountDeltaPp: number) => void;
}) {
  const adjusted = growthDeltaPp !== 0 || discountDeltaPp !== 0;
  // A value at net asset value doesn't depend on earnings growth, so that slider would do nothing.
  const atNetAssetValue = base.profile.id === "netAssetValue";

  return (
    <Card className="p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Känslighetsanalys</h2>
          <p className="mt-0.5 text-sm text-muted">
            Ändra antagandena och se hur värderingen rör sig. Allt räknas om direkt i webbläsaren.
          </p>
        </div>
        {adjusted && (
          <button
            type="button"
            onClick={() => onChange(0, 0)}
            className="shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium text-muted transition-colors hover:border-line-strong hover:text-fg"
          >
            Återställ
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {!atNetAssetValue && (
          <Slider
            id="growth-delta"
            label="Vinsttillväxt år 1"
            value={growthDeltaPp}
            min={-10}
            max={10}
            step={0.5}
            base={pct(base.epsGrowth?.rate)}
            current={pct(current.epsGrowth?.rate)}
            onChange={(value) => onChange(value, discountDeltaPp)}
          />
        )}
        <Slider
          id="discount-delta"
          label="Avkastningskrav på eget kapital"
          value={discountDeltaPp}
          min={-4}
          max={4}
          step={0.25}
          base={pct(base.capital.costOfEquity)}
          current={pct(current.capital.costOfEquity)}
          onChange={(value) => onChange(growthDeltaPp, value)}
        />
      </div>

      <p className="mt-4 border-t pt-3 text-xs leading-relaxed text-faint">
        {atNetAssetValue
          ? "Tillgångarna förväntas avkasta basscenariots avkastningskrav, så ett högre krav ger en rabatt mot substansvärdet och ett lägre en premie."
          : "Tillväxtreglaget flyttar alla modellers tillväxt lika mycket; avkastningskravet flyttar både avkastningskravet och WACC."}{" "}
        Basantaganden: riskfri ränta {pct(assumptions.riskFreeRate, 2)} ({assumptions.riskFreeSource}),
        riskpremie {pct(assumptions.equityRiskPremium)} ({assumptions.equityRiskPremiumSource}), beta{" "}
        {data.beta != null
          ? `${formatNumber(base.capital.beta, 2)} (rapporterat ${formatNumber(data.beta, 2)}, justerat mot 1 enligt Blume)`
          : "1,00 (saknas, marknadssnitt)"}
        , evig tillväxt {pct(assumptions.terminalGrowth)}. AI-analysen nedan beskriver alltid basscenariot.
      </p>
    </Card>
  );
}
