"use client";

import { useEffect, useState } from "react";

const STEPS = {
  ticker: "Hämtar marknadsdata, väljer jämförelsebolag, kör sju modeller och skriver analysen",
  upload: "Läser rapporterna, tar ut nyckeltal, kör sju modeller och skriver analysen",
};

export default function LoadingState({ mode }: { mode: keyof typeof STEPS }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div role="status" className="space-y-6">
      <p className="flex items-center justify-center gap-2 text-center text-sm text-muted">
        <span className="size-4 shrink-0 animate-spin rounded-full border-2 border-line-strong border-t-accent" aria-hidden="true" />
        <span>
          {STEPS[mode]}… <span className="num text-faint">{seconds} s</span>
        </span>
      </p>
      <div className="animate-pulse space-y-6" aria-hidden="true">
        <div className="h-9 w-64 rounded-lg bg-sunken" />
        <div className="h-72 rounded-xl bg-sunken" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="h-20 rounded-xl bg-sunken" />
          ))}
        </div>
      </div>
    </div>
  );
}
