"use client";

import { useMemo, useState } from "react";
import type { AnalyzeResponse } from "@/lib/types";
import { runValuation } from "@/lib/valuation/consensus";
import AnalysisSection from "@/components/AnalysisSection";
import ChartsSection from "@/components/ChartsSection";
import DataSources from "@/components/DataSources";
import KeyMetrics from "@/components/KeyMetrics";
import ModelGrid from "@/components/ModelGrid";
import PeerList from "@/components/PeerList";
import SensitivityPanel from "@/components/SensitivityPanel";
import StockHeader from "@/components/StockHeader";
import ValuationSummary from "@/components/ValuationSummary";

/**
 * Renders one analysis. The sensitivity sliders re-run the valuation engine
 * in the browser on the data already fetched, so adjusting them is instant
 * and costs no API calls. The parent remounts this component (via `key`)
 * for each new analysis, which resets the sliders.
 */
export default function Results({ result }: { result: AnalyzeResponse }) {
  const { data, assumptions, peers } = result;
  const [growthDeltaPp, setGrowthDeltaPp] = useState(0);
  const [discountDeltaPp, setDiscountDeltaPp] = useState(0);
  const adjusted = growthDeltaPp !== 0 || discountDeltaPp !== 0;

  const valuation = useMemo(
    () => (adjusted ? runValuation(data, peers, assumptions, { growthDeltaPp, discountDeltaPp }) : result.valuation),
    [adjusted, data, peers, assumptions, growthDeltaPp, discountDeltaPp, result.valuation],
  );

  return (
    <div className="space-y-8">
      <StockHeader data={data} />
      <ValuationSummary data={data} valuation={valuation} assumptions={assumptions} adjusted={adjusted} />
      <SensitivityPanel
        data={data}
        assumptions={assumptions}
        base={result.valuation}
        current={valuation}
        growthDeltaPp={growthDeltaPp}
        discountDeltaPp={discountDeltaPp}
        onChange={(growth, discount) => {
          setGrowthDeltaPp(growth);
          setDiscountDeltaPp(discount);
        }}
      />
      <KeyMetrics data={data} valuation={result.valuation} />
      <ChartsSection data={data} assumptions={assumptions} growthDeltaPp={growthDeltaPp} />
      <ModelGrid models={valuation.models} currency={data.currency} hasMarketPrice={data.hasMarketPrice} />
      <PeerList peers={peers} />
      <AnalysisSection analysis={result.analysis} error={result.analysisError} />
      <DataSources data={data} cachedAt={result.cachedAt} />
    </div>
  );
}
