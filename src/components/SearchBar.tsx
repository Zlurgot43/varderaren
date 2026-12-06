"use client";

import { useEffect, useId, useState, type FormEvent, type KeyboardEvent } from "react";

interface Suggestion {
  name: string;
  ticker: string;
  market: "US" | "SE";
  exchange?: string;
  currency?: string;
}

const MIN_QUERY = 2;
const DEBOUNCE_MS = 200;

/** "volv-b.st", "VOLV B" and "VOLV-B.ST" all compare equal. */
const canonical = (ticker: string) => ticker.toUpperCase().replace(/\.ST$/, "").replace(/[^A-Z0-9]/g, "");

/** Enter without a highlighted suggestion: an exact ticker match, else the top suggestion, else the text as typed. */
function bestMatch(input: string, suggestions: Suggestion[]): Suggestion | undefined {
  return suggestions.find((s) => canonical(s.ticker) === canonical(input)) ?? suggestions[0];
}

export default function SearchBar({
  onSearch,
  loading,
  examples,
  initialValue = "",
}: {
  onSearch: (ticker: string) => void;
  loading: boolean;
  examples: string[];
  initialValue?: string;
}) {
  const [value, setValue] = useState(initialValue);
  // The query each set of suggestions belongs to, so Enter never acts on results for older text.
  const [results, setResults] = useState<{ query: string; items: Suggestion[] }>({ query: "", items: [] });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();

  const query = value.trim();
  const visible = query.length >= MIN_QUERY ? results.items : [];
  const expanded = open && visible.length > 0;

  useEffect(() => {
    if (query.length < MIN_QUERY) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, { signal: controller.signal });
        const json = (await res.json()) as { results?: Suggestion[] };
        setResults({ query, items: json.results ?? [] });
        setActive(-1);
      } catch {
        // Aborted or offline: the typed text still works as a ticker.
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  function search(ticker: string) {
    setValue(ticker);
    setOpen(false);
    onSearch(ticker);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const current = results.query === query ? visible : [];
    const pick = active >= 0 ? visible[active] : bestMatch(query, current);
    if (pick) search(pick.ticker);
    else if (query) search(query);
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!visible.length) return;
      event.preventDefault();
      setOpen(true);
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) => (current + step + visible.length) % visible.length);
    } else if (event.key === "Escape") {
      setOpen(false);
      setActive(-1);
    }
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <form onSubmit={submit} className="flex w-full max-w-xl gap-2" role="search">
        <div className="relative min-w-0 flex-1">
          <label htmlFor="ticker" className="sr-only">
            Bolag eller ticker
          </label>
          <input
            id="ticker"
            type="text"
            role="combobox"
            aria-expanded={expanded}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={handleKey}
            placeholder="Bolag eller ticker, t.ex. Volvo eller AAPL"
            className="w-full rounded-lg border border-line-strong bg-surface px-4 py-3 text-base outline-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent-soft"
            autoComplete="off"
            spellCheck={false}
            maxLength={40}
          />
          {expanded && (
            <ul
              id={listId}
              role="listbox"
              aria-label="Förslag"
              className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-lg border bg-surface py-1 text-left shadow-card"
            >
              {visible.map((s, i) => (
                <li
                  key={s.ticker}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  // mousedown, not click: it fires before the input's blur closes the list.
                  onMouseDown={(e) => {
                    e.preventDefault();
                    search(s.ticker);
                  }}
                  onMouseEnter={() => setActive(i)}
                  className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-2 ${i === active ? "bg-accent-soft" : ""}`}
                >
                  <span className="min-w-0 truncate font-medium">{s.name}</span>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-faint">
                    <span className="num text-muted">{s.ticker}</span>
                    {s.exchange ?? (s.market === "SE" ? "Stockholm" : "USA")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <button
          type="submit"
          disabled={loading || !query}
          className="rounded-lg bg-accent px-5 py-3 font-medium text-white transition-colors hover:bg-accent-strong disabled:opacity-50 dark:text-canvas"
        >
          {loading ? "Värderar…" : "Värdera"}
        </button>
      </form>
      <div className="flex flex-wrap items-center justify-center gap-2 text-sm text-faint">
        <span>Prova:</span>
        {examples.map((ticker) => (
          <button
            key={ticker}
            type="button"
            disabled={loading}
            onClick={() => search(ticker)}
            className="num rounded-full border px-2.5 py-1 transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
          >
            {ticker}
          </button>
        ))}
      </div>
    </div>
  );
}
