"use client";

import { useCallback, useEffect, useState } from "react";
import { useAnalysis } from "@/hooks/useAnalysis";
import Footer from "@/components/Footer";
import LoadingState from "@/components/LoadingState";
import Navbar from "@/components/Navbar";
import Results from "@/components/Results";
import SearchBar from "@/components/SearchBar";
import UploadForm from "@/components/UploadForm";

type Mode = "ticker" | "upload";

const MODES: { id: Mode; label: string }[] = [
  { id: "ticker", label: "Sök bolag" },
  { id: "upload", label: "Ladda upp rapporter" },
];

export default function Home({
  demo,
  examples,
  sharedTicker,
}: {
  demo: boolean;
  examples: string[];
  /** From a shared link (?ticker=VOLV-B.ST): analyzed as soon as the page opens. */
  sharedTicker?: string;
}) {
  const [mode, setMode] = useState<Mode>("ticker");
  const { state, run } = useAnalysis();
  const { company } = state;

  const searchTicker = useCallback(
    (ticker: string) => {
      // The address doubles as a shareable link to this analysis.
      window.history.replaceState(null, "", `?ticker=${encodeURIComponent(ticker)}`);
      return run((signal) =>
        fetch("/api/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ticker }),
          signal,
        }),
      );
    },
    [run],
  );

  const uploadReports = (files: File[], companyName: string) => {
    window.history.replaceState(null, "", window.location.pathname);
    const form = new FormData();
    files.forEach((file) => form.append("files", file));
    if (companyName) form.append("companyName", companyName);
    return run((signal) => fetch("/api/upload-analyze", { method: "POST", body: form, signal }));
  };

  useEffect(() => {
    if (sharedTicker) void searchTicker(sharedTicker);
  }, [sharedTicker, searchTicker]);

  const busy = state.status === "loading" || state.status === "streaming";

  return (
    <>
      <Navbar />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6">
        {!company && state.status !== "loading" && (
          <div className="mx-auto max-w-2xl pt-14 pb-8 text-center sm:pt-20">
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Vad är aktien värd?</h1>
            <p className="mt-3 text-muted">
              Sju klassiska värderingsmodeller, en viktad konsensus och en omvänd DCF som visar vad marknaden prisar
              in. Sök efter ett bolag, eller ladda upp årsredovisningar för vilket bolag som helst.
            </p>
            {demo && (
              <p className="mx-auto mt-5 max-w-xl rounded-lg bg-accent-soft px-4 py-2.5 text-sm text-accent-strong">
                Demoläge: appen körs utan API-nycklar och visar sparade analyser av {examples.join(", ")}.
              </p>
            )}
          </div>
        )}

        <div className={company || state.status === "loading" ? "pt-8 pb-10" : "pb-12"}>
          <div className="mb-5 flex justify-center">
            <div className="inline-flex rounded-lg border bg-surface p-1" role="group" aria-label="Typ av värdering">
              {MODES.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={mode === id}
                  onClick={() => setMode(id)}
                  className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${
                    mode === id ? "bg-accent text-white dark:text-canvas" : "text-muted hover:text-fg"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {mode === "ticker" ? (
            <SearchBar onSearch={searchTicker} loading={busy} examples={examples} initialValue={sharedTicker} />
          ) : demo ? (
            <p className="mx-auto max-w-xl rounded-lg border border-dashed px-5 py-4 text-center text-sm text-muted">
              Att läsa årsredovisningar kräver en Gemini-nyckel, så det fungerar inte i demoläget (se README).
            </p>
          ) : (
            <UploadForm onSubmit={uploadReports} loading={busy} />
          )}
        </div>

        {state.status === "error" && (
          <p role="alert" className="mx-auto mb-10 max-w-xl rounded-xl border border-negative bg-negative-soft px-4 py-3 text-center text-sm text-negative">
            {state.error}
          </p>
        )}

        {state.status === "loading" && <LoadingState mode={mode} />}
        {company && <Results key={state.runId} state={state} company={company} />}
      </main>
      <Footer />
    </>
  );
}
