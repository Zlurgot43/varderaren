"use client";

import { useState, type FormEvent } from "react";

const EXAMPLES = ["AAPL", "MSFT", "NVDA", "VOLV-B.ST", "ERIC-B.ST"];

export default function SearchBar({ onSearch, loading }: { onSearch: (ticker: string) => void; loading: boolean }) {
  const [value, setValue] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const ticker = value.trim();
    if (ticker) onSearch(ticker);
  }

  function tryExample(ticker: string) {
    setValue(ticker);
    onSearch(ticker);
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <form onSubmit={submit} className="flex w-full max-w-xl gap-2" role="search">
        <label htmlFor="ticker" className="sr-only">
          Ticker
        </label>
        <input
          id="ticker"
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Ticker, t.ex. AAPL eller VOLV-B.ST"
          className="num min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-4 py-3 text-base uppercase outline-none placeholder:normal-case placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent-soft"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          maxLength={20}
        />
        <button
          type="submit"
          disabled={loading || !value.trim()}
          className="rounded-lg bg-accent px-5 py-3 font-medium text-white transition-colors hover:bg-accent-strong disabled:opacity-50 dark:text-canvas"
        >
          {loading ? "Värderar…" : "Värdera"}
        </button>
      </form>
      <div className="flex flex-wrap items-center justify-center gap-2 text-sm text-faint">
        <span>Prova:</span>
        {EXAMPLES.map((ticker) => (
          <button
            key={ticker}
            type="button"
            disabled={loading}
            onClick={() => tryExample(ticker)}
            className="num rounded-full border px-2.5 py-1 transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
          >
            {ticker}
          </button>
        ))}
      </div>
    </div>
  );
}
