"use client";

import { useMemo, useState } from "react";
import type { AnalysisState } from "@/hooks/useAnalysis";
import type { CompanyAnalysis } from "@/lib/types";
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
 * Renders one analysis while it streams in. The valuation is computed here,
 * in the browser, from the company data and peers, so the sensitivity
 * sliders re-run it instantly without any API calls. The parent gives each
 * analysis its own instance (via `key`), which resets the sliders.
 */
export default function Results({ state, company }: { state: AnalysisState; company: CompanyAnalysis }) {
  const { data, assumptions } = company;
  const [growthDeltaPp, setGrowthDeltaPp] = useState(0);
  const [discountDeltaPp, setDiscountDeltaPp] = useState(0);
  const adjusted = growthDeltaPp !== 0 || discountDeltaPp !== 0;

  const base = useMemo(() => runValuation(data, state.peers ?? [], assumptions), [data, state.peers, assumptions]);
  // The peers only change the valuation when this kind of company is valued against them.
  const peersPending = state.peers === null && base.models.some((m) => m.id === "relative" && m.baseWeight > 0);
  const valuation = useMemo(
    () => (adjusted ? runValuation(data, state.peers ?? [], assumptions, { growthDeltaPp, discountDeltaPp }) : base),
    [adjusted, base, data, state.peers, assumptions, growthDeltaPp, discountDeltaPp],
  );

  return (
    <div className="space-y-8">
      <StockHeader data={data} />
      {company.recordedAt && (
        <p className="rounded-lg bg-accent-soft px-4 py-2.5 text-sm text-accent-strong">
          Demoläge: analysen sparades {company.recordedAt}, så kurser och nyckeltal är inte dagsaktuella.
        </p>
      )}
      <ValuationSummary data={data} valuation={valuation} adjusted={adjusted} peersPending={peersPending} />
      <SensitivityPanel
        data={data}
        assumptions={assumptions}
        base={base}
        current={valuation}
        growthDeltaPp={growthDeltaPp}
        discountDeltaPp={discountDeltaPp}
        onChange={(growth, discount) => {
          setGrowthDeltaPp(growth);
          setDiscountDeltaPp(discount);
        }}
      />
      <KeyMetrics data={data} valuation={base} />
      <ChartsSection data={data} assumptions={assumptions} growthDeltaPp={growthDeltaPp} />
      <ModelGrid
        models={valuation.models}
        currency={data.currency}
        hasMarketPrice={data.hasMarketPrice}
        pending={peersPending ? ["relative"] : []}
      />
      <PeerList peers={state.peers} />
      <AnalysisSection analysis={state.analysis} error={state.analysisError} pending={!state.analysis && !state.analysisError} />
      <DataSources data={data} cachedAt={company.cachedAt} extraNotes={state.peersNote ? [state.peersNote] : []} />
    </div>
  );
}
