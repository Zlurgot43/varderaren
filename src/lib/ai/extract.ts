// Reads multi-year financials out of uploaded annual reports. Gemini accepts
// PDFs inline, so every document goes into a single request and the model
// merges the fiscal years it finds into one series.

import { z } from "zod";
import { structuredGenerate, type GeminiPart, type GeminiSchema } from "@/lib/ai/structured";
import type { YearlyFinancials } from "@/lib/types";

/** Inline data counts toward Gemini's 20 MB request limit after base64 encoding (+33 %), so stay well below it. */
const MAX_TOTAL_INLINE_BYTES = 14 * 1024 * 1024;

export interface UploadedFile {
  filename: string;
  buffer: Buffer;
  mimeType: string;
}

const nullableNumber = z.number().nullable();

const YearSchema = z.object({
  fiscalYear: z.string(),
  revenue: nullableNumber,
  ebitda: nullableNumber,
  netIncome: nullableNumber,
  eps: nullableNumber,
  operatingCashFlow: nullableNumber,
  capitalExpenditure: nullableNumber,
  interestExpense: nullableNumber,
  fcf: nullableNumber,
  totalDebt: nullableNumber,
  totalCash: nullableNumber,
  totalEquity: nullableNumber,
  sharesOutstanding: nullableNumber,
});

const ExtractionSchema = z.object({
  companyName: z.string(),
  currency: z.string(),
  sector: z.string().nullable(),
  industry: z.string().nullable(),
  years: z.array(YearSchema).min(1),
});

const numberField = (description?: string) => ({ type: "NUMBER", nullable: true, ...(description && { description }) });

const EXTRACTION_GEMINI_SCHEMA: GeminiSchema = {
  type: "OBJECT",
  properties: {
    companyName: { type: "STRING" },
    currency: { type: "STRING", description: "ISO 4217 code of the reporting currency, e.g. SEK, USD, EUR." },
    sector: { type: "STRING", nullable: true },
    industry: { type: "STRING", nullable: true },
    years: {
      type: "ARRAY",
      description: "One entry per fiscal year found, oldest first.",
      items: {
        type: "OBJECT",
        properties: {
          fiscalYear: { type: "STRING", description: "As the report labels the period, e.g. '2024' or '2023/2024'." },
          revenue: numberField(),
          ebitda: numberField("Only if reported; do not compute."),
          netIncome: numberField("Profit attributable to the parent company's shareholders."),
          eps: numberField(),
          operatingCashFlow: numberField(),
          capitalExpenditure: numberField("Investments in property, plant and equipment and intangible assets."),
          interestExpense: numberField("Interest expense (räntekostnader), as a positive number."),
          fcf: numberField("Only if reported as a line item; do not compute."),
          totalDebt: numberField("Interest-bearing liabilities, including lease liabilities (IFRS 16)."),
          totalCash: numberField("Cash and cash equivalents plus short-term investments."),
          totalEquity: numberField("Equity attributable to the parent company's shareholders."),
          sharesOutstanding: numberField(),
        },
        required: ["fiscalYear"],
      },
    },
  },
  required: ["companyName", "currency", "years"],
};

const SYSTEM_INSTRUCTION = `You extract financial data from annual and interim reports for a valuation tool.
Read figures exactly as reported, in the reporting currency. Convert only the stated scale to whole units
(1 234 under "SEK million" becomes 1234000000). Never compute or estimate a figure that is not stated; use null.
When the same year appears in several documents, use the most complete figures and list the year once.`;

type ExtractedYear = z.infer<typeof YearSchema>;

/** Free cash flow is computed here, not by the model: reported FCF if stated, otherwise operating cash flow − capex. */
function toYearlyFinancials({ capitalExpenditure, ...year }: ExtractedYear): YearlyFinancials {
  const defined = (value: number | null) => value ?? undefined;
  const computedFcf =
    year.operatingCashFlow != null && capitalExpenditure != null
      ? year.operatingCashFlow - Math.abs(capitalExpenditure)
      : undefined;
  return {
    fiscalYear: year.fiscalYear,
    revenue: defined(year.revenue),
    ebitda: defined(year.ebitda),
    netIncome: defined(year.netIncome),
    eps: defined(year.eps),
    operatingCashFlow: defined(year.operatingCashFlow),
    interestExpense: year.interestExpense != null ? Math.abs(year.interestExpense) : undefined,
    fcf: year.fcf ?? computedFcf,
    totalDebt: defined(year.totalDebt),
    totalCash: defined(year.totalCash),
    totalEquity: defined(year.totalEquity),
    sharesOutstanding: defined(year.sharesOutstanding),
  };
}

export interface ExtractedCompanyData {
  companyName: string;
  currency: string;
  sector: string | null;
  industry: string | null;
  /** Oldest first. */
  years: YearlyFinancials[];
  warnings: string[];
}

export async function extractCompanyFinancials(files: UploadedFile[]): Promise<ExtractedCompanyData> {
  const warnings: string[] = [];
  const parts: GeminiPart[] = [{ text: "Extrahera bolagets årsvisa nyckeltal ur följande dokument." }];

  let totalBytes = 0;
  for (const file of files) {
    if (totalBytes + file.buffer.byteLength > MAX_TOTAL_INLINE_BYTES) {
      warnings.push(`${file.filename} hoppades över: de uppladdade filerna är tillsammans för stora.`);
      continue;
    }
    totalBytes += file.buffer.byteLength;
    parts.push({ text: `Dokument: ${file.filename}` });
    parts.push({ inlineData: { mimeType: file.mimeType, data: file.buffer.toString("base64") } });
  }
  if (totalBytes === 0) throw new Error("Filerna är för stora för att analyseras.");

  const extracted = await structuredGenerate({
    schema: EXTRACTION_GEMINI_SCHEMA,
    zodSchema: ExtractionSchema,
    maxOutputTokens: 4000,
    temperature: 0.1,
    timeoutMs: 90_000,
    systemInstruction: SYSTEM_INSTRUCTION,
    parts,
  });

  return {
    companyName: extracted.companyName,
    currency: extracted.currency.toUpperCase(),
    sector: extracted.sector,
    industry: extracted.industry,
    years: extracted.years.map(toYearlyFinancials).sort((a, b) => a.fiscalYear.localeCompare(b.fiscalYear)),
    warnings,
  };
}
