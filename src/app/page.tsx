"use client";

import { useState } from "react";
import type { AnalyzeResponse } from "@/lib/types";
import Footer from "@/components/Footer";
import LoadingState from "@/components/LoadingState";
import Navbar from "@/components/Navbar";
import Results from "@/components/Results";
import SearchBar from "@/components/SearchBar";
import UploadForm from "@/components/UploadForm";

type Mode = "ticker" | "upload";

const MODES: { id: Mode; label: string }[] = [
  { id: "ticker", label: "Sök ticker" },
  { id: "upload", label: "Ladda upp rapporter" },
];

export default function Home() {
  const [mode, setMode] = useState<Mode>("ticker");
  // `id` gives each analysis its own <Results> instance, so its sliders start at zero.
  const [result, setResult] = useState<{ id: number; response: AnalyzeResponse } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function analyze(request: () => Promise<Response>) {
    setLoading(true);
    setError(null);
    try {
      const res = await request();
      const json = await res.json().catch(() => ({ error: `Servern svarade ${res.status}.` }));
      if (!res.ok) throw new Error(json.error ?? "Något gick fel.");
      setResult((previous) => ({ id: (previous?.id ?? 0) + 1, response: json as AnalyzeResponse }));
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : "Något gick fel.");
    } finally {
      setLoading(false);
    }
  }

  const searchTicker = (ticker: string) =>
    analyze(() =>
      fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticker }),
      }),
    );

  const uploadReports = (files: File[], companyName: string) => {
    const form = new FormData();
    files.forEach((file) => form.append("files", file));
    if (companyName) form.append("companyName", companyName);
    return analyze(() => fetch("/api/upload-analyze", { method: "POST", body: form }));
  };

  return (
    <>
      <Navbar />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6">
        {!result && (
          <div className="mx-auto max-w-2xl pt-14 pb-8 text-center sm:pt-20">
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Vad är aktien värd?</h1>
            <p className="mt-3 text-muted">
              Sju klassiska värderingsmodeller, en viktad konsensus och en omvänd DCF som visar vad marknaden prisar
              in. Sök en ticker, eller ladda upp årsredovisningar för vilket bolag som helst.
            </p>
          </div>
        )}

        <div className={result ? "pt-8 pb-10" : "pb-12"}>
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
            <SearchBar onSearch={searchTicker} loading={loading} />
          ) : (
            <UploadForm onSubmit={uploadReports} loading={loading} />
          )}
        </div>

        {error && (
          <p role="alert" className="mx-auto mb-10 max-w-xl rounded-xl border border-negative bg-negative-soft px-4 py-3 text-center text-sm text-negative">
            {error}
          </p>
        )}

        {loading ? <LoadingState mode={mode} /> : result && <Results key={result.id} result={result.response} />}
      </main>
      <Footer />
    </>
  );
}
