# Värderaren

Stock valuation for retail investors. Search a US or Stockholm-listed ticker, or upload a company's annual reports, and get:

- **Seven valuation models** combined into a weighted consensus fair value, shown on a "football field" chart against the share price
- **A reverse DCF** that answers *what growth is the current price assuming?*, and compares it with the growth the models use
- **Live sensitivity analysis**: sliders for growth and required return re-run the whole engine in the browser, instantly
- **AI-selected peer companies** for a relative valuation, and **a written analysis in Swedish** based only on the computed figures
- **Valuation from PDFs**: multi-year figures are read out of uploaded annual reports, so private companies work too

The interface is in Swedish.

## How it works

```mermaid
flowchart LR
  input["Ticker or PDF reports"] --> data["Data providers<br/>FMP · Twelve Data · Avanza · Gemini (PDF)"]
  data --> peers["Gemini proposes 6 ranked peers<br/>the first 4 with market data are used"]
  data --> rates["Live risk-free rate<br/>US Treasury · Riksbanken"]
  peers --> engine["Valuation engine<br/>7 models · consensus · reverse DCF"]
  rates --> engine
  engine --> analysis["Gemini writes the analysis<br/>from the computed figures"]
  engine --> ui["UI · sliders re-run the engine client-side"]
  analysis --> ui
```

The valuation engine (`src/lib/valuation`) is pure TypeScript with no I/O, so the same code runs on the server for the
first result and in the browser when the sliders move. Data access lives in `src/lib/providers`, the AI calls in
`src/lib/ai`, and `src/lib/analyze.ts` is the pipeline both API routes share.

The AI never produces a number the app relies on: Gemini picks peers (whose data is then fetched), reads PDFs (with
derived figures such as free cash flow computed in code), and writes prose about figures the engine has already
calculated. Every AI call is time-boxed, and the valuation still renders if one fails.

## Valuation methodology

| Model | Method | Base weight |
|---|---|---|
| DCF (EPS) | EPS discounted at the cost of equity over a 10-year forecast | 20 % |
| DCF (free cash flow) | FCF discounted at WACC, then net debt subtracted | 20 % |
| P/E | Justified P/E from the Gordon growth model | 15 % |
| EV/EBITDA | Justified EV/EBITDA, with EBITDA converted to cash first | 15 % |
| Relative | Median P/E and EV/EBITDA of at least three priced peers | 20 % |
| P/B | Justified P/B, (ROE − g) / (r − g) | 5 % |
| Graham | Benjamin Graham's revised formula | 5 % |

Design decisions worth knowing:

- **Growth per driver.** Each model uses the growth of what it discounts: EPS growth for the EPS models, EBITDA growth
  for EV/EBITDA, and so on. Buybacks make EPS grow faster than revenue, so one shared rate would bias the models.
  The forward analyst consensus is preferred over the historical CAGR, and the UI says which one was used.
- **One growth path.** The DCFs fade growth linearly from the near-term rate to terminal growth over ten years. The
  single-stage multiples use the average rate along that same path, and the charts project along it too.
- **Buybacks count as payout.** The justified P/E derives the payout ratio from ROE and growth (1 − g / ROE) rather
  than using the dividend payout ratio, which would punish companies that return cash through buybacks.
- **EBITDA is not cash.** The justified EV/EBITDA multiple is scaled by the company's own FCF/EBITDA conversion.
- **Reverse DCF.** The EPS DCF is solved backwards, by bisection, for the growth rate that justifies today's price.
- **Sourced cost of capital.** CAPM with a live risk-free rate: the 20-year Treasury paired with Kroll's recommended
  5.0 % US equity risk premium, and the Swedish 10-year government bond with PwC's 5.9 % Swedish market risk premium.
- **No guessing.** A model without the inputs it needs is excluded and the remaining weights are rescaled. For
  technology companies, P/B and Graham are shown as unweighted references, since buybacks and unbooked intangibles
  distort book value. Justified multiples are bounded to a plausible range, and the UI says when that happens.

## Data sources and limitations

- **Financial Modeling Prep** (free plan) provides US fundamentals, analyst estimates, price targets and Treasury
  yields. The free plan only covers a subset of US symbols; for others the app says so instead of failing silently.
- **Twelve Data** refreshes US prices in real time.
- **Avanza** provides Stockholm-listed stocks through the public, undocumented endpoints behind avanza.se. It is a
  current snapshot only, with no history, EBITDA or debt, so four of the seven models apply to Swedish stocks.
- **Riksbanken's** open API provides the Swedish 10-year government bond yield.
- **Google Gemini** selects peers, reads uploaded PDFs and writes the analysis.
- ADRs and other companies that report in a different currency from their share price are rejected rather than
  valued on mismatched figures.
- The cache is in memory, so it is per server process.

This is an educational tool, not financial advice.

## Getting started

Requires Node.js 20 or later.

```bash
npm install
cp .env.example .env.local   # then add the API keys (all have free tiers)
npm run dev
```

Open <http://localhost:3000>.

| Script | Purpose |
|---|---|
| `npm test` | Unit tests (Vitest) for the valuation engine, formatting and data routing |
| `npm run typecheck` | TypeScript, strict mode |
| `npm run lint` | ESLint |
| `npm run build` | Production build |

CI runs all four on every push (`.github/workflows/ci.yml`).

## Project structure

```
src/
  app/
    page.tsx               Search and upload, loading and results states
    api/analyze/           POST { ticker } → full analysis (cached for 10 minutes)
    api/upload-analyze/    POST multipart PDFs → full analysis
  components/              UI: valuation summary and football field, sensitivity, charts, models, peers
  lib/
    valuation/             Pure engine: cost of capital, growth, DCF, the seven models, consensus
    providers/             FMP, Twelve Data, Avanza, risk-free rates, peers, uploaded reports
    ai/                    Gemini client, peer selection, PDF extraction, written analysis
    analyze.ts             The pipeline shared by both API routes
```

Built with Next.js 16, React 19, TypeScript, Tailwind CSS 4, Zod and Vitest.
