# Värderaren

Stock valuation for retail investors. Search for a company on Nasdaq Stockholm or a US exchange, or upload a company's
annual reports, and get:

- **Seven valuation models** combined into a weighted fair value, shown on a "football field" against the share price
- **A reverse DCF** that answers *what does the price assume?* in plain terms: how fast earnings must grow for ten
  years to justify it, next to what the models assume and a research base rate
- **Live sensitivity analysis**: sliders for growth and required return re-run the whole engine in the browser
- **AI-selected peer companies** for a relative valuation, and **a written analysis in Swedish**
- **Valuation from PDFs**: multi-year figures are read out of uploaded annual reports, so private companies work too

The interface is in Swedish.

![Valuation of Volvo B: weighted fair value, every model against the share price, and the reverse DCF](docs/valuation-summary.jpg)

## Try it

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. Without API keys the app runs in **demo mode** on recorded analyses of Volvo B, Apple and
Caterpillar, so it works straight after cloning. For live data, copy `.env.example` to `.env.local` and add the keys
(all have free tiers). Requires Node.js 22 or later.

## How it works

```mermaid
flowchart LR
  search["Company search<br/>(Avanza, name or ticker)"] --> company
  pdf["Uploaded reports<br/>(Gemini reads the PDFs)"] --> company
  company["1 · Company data + live risk-free rate<br/>FMP · Twelve Data · Avanza · Riksbanken"] --> engine
  company --> peers["2 · Peers: Gemini proposes six,<br/>the first four with market data are used"]
  peers --> engine["Valuation engine<br/>runs in the browser"]
  engine --> analysis["3 · Written analysis<br/>(Gemini, from the computed figures)"]
```

An analysis streams in three steps over one response (newline-delimited JSON): the company data, then the peers, then
the written analysis. The valuation engine (`src/lib/valuation`) is pure TypeScript with no I/O, so the browser
computes the valuation itself as soon as the company data arrives — within a couple of seconds — and again whenever the
peers come in or a slider moves. The AI steps only ever delay the extras.

Gemini's role is limited and checked. It picks peers, whose figures then come from market data, not from the model. It
writes the analysis from figures the engine has already calculated. Reading uploaded PDFs is the one place where it
supplies base figures; derived ones such as free cash flow are computed in code, and the extracted figures are shown in
the charts and tables. Every AI call is time-boxed, and the valuation renders even if one fails.

## Valuation methodology

The weights come in three families of roughly a third each, so no single set of inputs dominates. Models without the
inputs they need are left out and the remaining weights are rescaled.

| Family | Model | Method | Weight |
|---|---|---|---|
| Equity | DCF (EPS) | Earnings left after the reinvestment growth requires, discounted at the cost of equity | 20 % |
| | P/E | Justified P/E from the Gordon growth model | 10 % |
| | P/B | Justified P/B, (ROE − g) / (r − g) | 5 % |
| Firm | DCF (free cash flow) | Free cash flow to the firm, discounted at WACC, less net debt | 20 % |
| | EV/EBITDA | Justified multiple, with EBITDA first converted to cash | 15 % |
| Market | Relative | Median P/E and EV/EBITDA of at least three priced peers | 30 % |
| Reference | Graham | Benjamin Graham's revised formula, shown but not weighted | — |

The decisions behind it:

- **Growth isn't free.** To grow g a year at return ROE, a company must retain g / ROE of its earnings, so the EPS DCF
  discounts only the rest, 1 − g / ROE. This is the value driver formula (Koller et al., *Valuation*) applied year by
  year; it is the same payout the justified P/E uses, and it means growth adds value only when ROE beats the cost of
  equity.
- **No double-counted debt.** Reported free cash flow is after interest, so after-tax interest is added back before
  discounting at WACC and subtracting net debt.
- **High growth fades fast.** Chan, Karceski & Lakonishok (2003) find no persistence in long-term earnings growth
  beyond chance, and analysts' forecasts are too optimistic. Near-term growth comes from the analyst consensus, and its
  excess over terminal growth halves every two years. The single-stage multiples and the chart projections use the
  same path.
- **Revenue history, not earnings history.** The same study finds some persistence in sales growth but essentially
  none in earnings growth. Without an analyst forecast, every driver therefore follows the company's historical revenue
  growth rather than its past EPS growth.
- **Each model uses its own driver**: EPS growth for the EPS models, EBITDA growth for EV/EBITDA. Buybacks make EPS
  outgrow revenue, so one shared growth rate would bias the models built on the others.
- **Sector profiles.** Banks and insurers are valued mainly on book value against ROE, since free cash flow and
  EV/EBITDA say little when debt is part of the business. For technology companies P/B becomes a reference, as
  buybacks and unbooked intangibles distort book value. The app says which profile applies and why.
- **Net asset value where the books are at fair value.** Property companies and investment companies that only hold
  stakes carry their assets at fair value, so their profit is mostly unrealized value changes and the earnings models
  would mistake a good year on the market for earnings power. Assets at fair value are expected to earn what the
  market requires of them, which leaves no residual income: they are valued at book value, P/B 1, and a stricter
  required return turns that into a discount. An investment company that reports revenue of its own (Avanza files
  EQT, a private equity manager, and industrial groups such as Latour under the same label) carries its businesses
  at cost instead, so it is valued on earnings like any other company.
- **Sourced cost of capital.** CAPM with a live risk-free rate: the 20-year US Treasury (floored at 3.5 %) paired with
  Kroll's recommended 5.0 % equity risk premium, and Riksbanken's 10-year government bond yield paired with the 5.7 %
  Swedish market risk premium from PwC's Riskpremiestudien 2026. A reported beta is one regression's noisy estimate
  (EQT's ranges from 0.4 to 1.7 depending on the period measured), so it is shrunk toward 1 the way Bloomberg's
  adjusted beta is, 0.67 × beta + 0.33 (Blume, 1975). Every assumption and its source is shown in the app.
- **Bounded where formulas explode.** Justified multiples and yearly payouts are bounded to plausible ranges, and the
  app says when a bound applies.
- **Honest output.** The consensus shows the range between the weighted models, values are rounded to the precision a
  valuation supports, and each model can show its full calculation with the actual numbers filled in.

## Data sources and limitations

- **Financial Modeling Prep** (free plan): US fundamentals, analyst estimates, price targets and Treasury yields. The
  free plan covers only a subset of US symbols; for the rest the app falls back to Avanza.
- **Twelve Data**: real-time US prices.
- **Avanza**: Stockholm-listed stocks, through the public but undocumented endpoints behind avanza.se: key figures,
  plus yearly revenue, profit and EPS. Without EBITDA or debt figures, DCF on free cash flow and EV/EBITDA can't run
  for Swedish stocks. The endpoints can change without notice, so responses are validated with Zod and a scheduled
  workflow checks them daily.
- **Riksbanken**: the Swedish 10-year government bond yield, from its open API.
- **Google Gemini**: peer selection, reading uploaded PDFs and the written analysis.
- ADRs and other companies whose statements are in a different currency from their share price are rejected rather
  than valued on mismatched figures.
- The cache and the rate limits live in memory in one server process; several instances would need a shared store.

This is an educational tool, not financial advice.

## Development

| Script | Purpose |
|---|---|
| `npm run dev` | Development server (demo mode without keys) |
| `npm test` | Unit, contract and property-based tests (Vitest, fast-check) |
| `npm run test:upstream` | Live checks against the real data sources |
| `npm run typecheck` | TypeScript, strict mode |
| `npm run lint` | ESLint |
| `npm run build` | Production build |
| `npm run record-demo` | Re-record the demo snapshots from a running server with keys |

The tests cover the valuation engine with hand-calculated cases, invariants that must hold for any input (value falls
as the required return rises, the reverse DCF recovers the growth behind a price, weights sum to 100 %), and contract
tests that replay recorded responses from every data source through the providers. CI runs lint, typecheck, tests and
build on every push; a separate scheduled workflow runs the live checks every morning.

```
src/
  app/
    page.tsx               Reads demo mode and shared links (?ticker=VOLV-B.ST)
    api/analyze/           POST { ticker } → streamed analysis
    api/upload-analyze/    POST multipart PDFs → streamed analysis
    api/search/            GET ?q= → company search
  components/              UI: summary and football field, sensitivity, charts, models, peers
  hooks/useAnalysis.ts     Reads the stream into page state
  lib/
    valuation/             Pure engine: cost of capital, growth, DCF, the seven models, consensus
    providers/             FMP, Twelve Data, Avanza, risk-free rates, peers, uploaded reports
    ai/                    Gemini client, peer selection, PDF extraction, written analysis
    analyze.ts             The three-step pipeline shared by both analysis routes
  demo/                    Recorded analyses for demo mode
  test/                    Fixtures and recorded upstream responses
```

Built with Next.js 16, React 19, TypeScript, Tailwind CSS 4, Zod, Vitest and fast-check. MIT licensed.
