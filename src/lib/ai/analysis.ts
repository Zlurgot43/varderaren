import { z } from "zod";
import { structuredGenerate, type GeminiSchema } from "@/lib/ai/structured";
import type { FinancialData, ValuationAssumptions, ValuationResult } from "@/lib/types";
import { formatCurrency, formatNumber, formatPercent, formatPlainPercent as pct } from "@/lib/format";

const AnalysisSchema = z.object({
  summary: z.string(),
  strengths: z.array(z.string()).length(3),
  risks: z.array(z.string()).length(3),
  valuationComments: z.array(z.string()).min(2).max(3),
  conclusion: z.string(),
});

export type AnalysisText = z.infer<typeof AnalysisSchema>;

const ANALYSIS_GEMINI_SCHEMA: GeminiSchema = {
  type: "OBJECT",
  properties: {
    summary: { type: "STRING", description: "One paragraph summarizing the valuation picture." },
    strengths: { type: "ARRAY", minItems: 3, maxItems: 3, items: { type: "STRING" }, description: "Exactly 3 strengths." },
    risks: { type: "ARRAY", minItems: 3, maxItems: 3, items: { type: "STRING" }, description: "Exactly 3 risks." },
    valuationComments: {
      type: "ARRAY",
      minItems: 2,
      maxItems: 3,
      items: { type: "STRING" },
      description: "2–3 observations about the models: where they agree, where they diverge and why.",
    },
    conclusion: { type: "STRING", description: "A short, balanced concluding paragraph." },
  },
  required: ["summary", "strengths", "risks", "valuationComments", "conclusion"],
};

const SYSTEM_INSTRUCTION = `Du är aktieanalytiker och skriver korta, balanserade analyser på svenska för privatpersoner
som lär sig aktievärdering. Skriv sakligt och utan överdrifter. Ge ingen köp- eller säljrekommendation; beskriv vad
värderingen visar och vad som talar för och emot. Använd bara siffrorna du får och hitta inte på nya.
Procentsatserna mot kursen anger modellvärdet jämfört med kursen (−20 % betyder att värdet ligger 20 % under kursen);
återge dem så och räkna inte om dem till premier eller rabatter. Skriv siffror på svenskt vis (decimalkomma).`;

/** The model only sees figures the engine has already calculated; it explains them, it doesn't produce them. */
export async function generateAnalysis(
  data: FinancialData,
  valuation: ValuationResult,
  assumptions: ValuationAssumptions,
): Promise<AnalysisText> {
  const money = (value: number | null | undefined) => formatCurrency(value, data.currency);
  const listed = data.hasMarketPrice;

  const models = valuation.models
    .map((m) => {
      if (m.excluded) return `- ${m.label}: ej beräknad (${m.excludedReason})`;
      const vsPrice = listed ? `, ${formatPercent(m.upsidePct)} mot kursen` : "";
      const role = m.isReference ? "referens, ingen vikt" : `vikt ${pct(m.normalizedWeight, 0)}`;
      return `- ${m.label}: ${money(m.fairValue)}${vsPrice} (${role}). ${m.inputsNote ?? ""}`;
    })
    .join("\n");

  const { consensus, capital, epsGrowth, expectation, profile } = valuation;
  const lines = [
    `Bolag: ${data.companyName}${data.ticker ? ` (${data.ticker})` : ""}`,
    `Sektor: ${[data.sector, data.industry].filter(Boolean).join(" / ") || "okänd"}`,
    listed
      ? `Aktiekurs: ${money(data.price)}`
      : "Ingen aktiekurs finns (värderat från uppladdade årsredovisningar). Jämför inte mot någon kurs.",
    listed && data.marketCap ? `Marknadsvärde: ${formatNumber(data.marketCap / 1e9)} miljarder ${data.currency}` : null,
    `ROE: ${pct(data.roe)}. Nettomarginal: ${pct(data.netMargin)}. Beta: ${
      data.beta != null
        ? `${formatNumber(capital.beta, 2)} (rapporterat ${formatNumber(data.beta, 2)}, justerat mot 1 enligt Blume)`
        : "saknas, marknadssnittet 1,00 används"
    }.`,
    `Avkastningskrav på eget kapital: ${pct(capital.costOfEquity)}. WACC: ${pct(capital.wacc)}. Riskfri ränta: ${pct(assumptions.riskFreeRate)}.`,
    epsGrowth ? `Antagen vinsttillväxt år 1: ${pct(epsGrowth.rate)} (${epsGrowth.source}), avtar mot ${pct(assumptions.terminalGrowth)}.` : null,
    expectation
      ? `Omvänd DCF: dagens kurs förutsätter att vinsten per aktie växer i snitt ${pct(expectation.impliedCagr)} per år i tio år (från ${money(expectation.eps)} till ${money(expectation.impliedEps)}). Modellerna räknar med i snitt ${pct(expectation.modelCagr)} per år.`
      : null,
    profile.note ? `Bolagstyp: ${profile.note}` : null,
    "",
    "Värderingsmodeller:",
    models,
    "",
    `Viktad konsensus: ${money(consensus.fairValue)}${listed ? ` (${formatPercent(consensus.upsidePct)} mot kursen)` : ""}, baserad på ${consensus.includedModels.length} modeller${consensus.range ? `, som spänner ${money(consensus.range.low)}–${money(consensus.range.high)}` : ""}.`,
  ];

  return structuredGenerate({
    schema: ANALYSIS_GEMINI_SCHEMA,
    zodSchema: AnalysisSchema,
    maxOutputTokens: 3000,
    temperature: 0.5,
    timeoutMs: 45_000,
    systemInstruction: SYSTEM_INSTRUCTION,
    parts: [{ text: lines.filter((line) => line != null).join("\n") }],
  });
}
