import type { FinancialData } from "@/lib/types";

export default function DataSources({
  data,
  cachedAt,
  extraNotes = [],
}: {
  data: FinancialData;
  cachedAt?: number;
  extraNotes?: string[];
}) {
  const { source } = data.dataQuality;
  const notes = [...data.dataQuality.notes, ...extraNotes];

  return (
    <details className="group rounded-xl border bg-sunken px-5 py-4 text-sm">
      <summary className="cursor-pointer list-none text-muted select-none [&::-webkit-details-marker]:hidden">
        <span className="font-medium text-fg">Datakällor och anmärkningar</span>
        <span className="ml-2 text-faint">
          {source}
          {cachedAt != null && ` · sparad ${new Date(cachedAt).toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit" })}`}
          {notes.length > 0 && ` · ${notes.length} ${notes.length === 1 ? "anmärkning" : "anmärkningar"}`}
        </span>
        <span className="float-right text-faint transition-transform group-open:rotate-180" aria-hidden="true">
          ▾
        </span>
      </summary>
      {notes.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-muted">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </details>
  );
}
