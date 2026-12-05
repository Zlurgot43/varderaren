import type { ReactNode } from "react";
import type { Signal } from "@/lib/types";

export function Card({ className = "", children }: { className?: string; children: ReactNode }) {
  return <div className={`rounded-xl border bg-surface shadow-card ${className}`}>{children}</div>;
}

export function SectionHeading({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h2 className="text-xs font-semibold tracking-wider text-faint uppercase">{children}</h2>
      {aside && <div className="text-xs text-faint">{aside}</div>}
    </div>
  );
}

const SIGNAL_STYLES: Record<Signal, string> = {
  KÖPVÄRD: "bg-positive-soft text-positive",
  NEUTRAL: "bg-caution-soft text-caution",
  DYR: "bg-negative-soft text-negative",
};

export function SignalBadge({ signal }: { signal: Signal | null }) {
  if (!signal) return null;
  return (
    <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold tracking-wide ${SIGNAL_STYLES[signal]}`}>
      {signal}
    </span>
  );
}

/** Text color for a signed change: green up, red down. */
export function changeTone(value: number | null | undefined): string {
  if (value == null || value === 0) return "text-muted";
  return value > 0 ? "text-positive" : "text-negative";
}

export function Logo({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="8" className="fill-accent" />
      <path
        d="M8 21.5l5-5 4 3.5 7-8.5"
        fill="none"
        className="stroke-surface"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="24" cy="11.5" r="2" className="fill-surface" />
    </svg>
  );
}
