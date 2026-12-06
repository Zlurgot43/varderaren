import type { AnalysisText } from "@/lib/types";
import { Card, Pending, SectionHeading } from "@/components/ui";

function Points({ title, items, marker, tone }: { title: string; items: string[]; marker: string; tone: string }) {
  return (
    <div>
      <h3 className={`mb-2 text-sm font-semibold ${tone}`}>{title}</h3>
      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item} className="flex gap-2 text-sm leading-relaxed">
            <span className={tone} aria-hidden="true">
              {marker}
            </span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function AnalysisSection({
  analysis,
  error,
  pending,
}: {
  analysis: AnalysisText | null;
  error?: string;
  pending: boolean;
}) {
  return (
    <section>
      <SectionHeading aside="Skriven av Google Gemini utifrån beräkningarna ovan">AI-analys</SectionHeading>
      {pending ? (
        <Pending>Analysen skrivs…</Pending>
      ) : analysis ? (
        <Card className="space-y-6 p-5 sm:p-7">
          <p className="leading-relaxed">{analysis.summary}</p>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <Points title="Styrkor" items={analysis.strengths} marker="+" tone="text-positive" />
            <Points title="Risker" items={analysis.risks} marker="−" tone="text-negative" />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">Om värderingen</h3>
            <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted">
              {analysis.valuationComments.map((comment) => (
                <li key={comment}>{comment}</li>
              ))}
            </ul>
          </div>
          <div className="border-t pt-5">
            <h3 className="mb-2 text-sm font-semibold">Slutsats</h3>
            <p className="leading-relaxed">{analysis.conclusion}</p>
          </div>
        </Card>
      ) : (
        <div className="rounded-xl border border-dashed p-5 text-sm text-muted">
          AI-analysen kunde inte skrivas just nu{error ? ` (${error})` : ""}. Värderingen ovan påverkas inte.
        </div>
      )}
    </section>
  );
}
