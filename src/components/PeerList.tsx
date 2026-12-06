import type { PeerCompany } from "@/lib/types";
import { formatMultiple } from "@/lib/format";
import { Card, Pending, SectionHeading } from "@/components/ui";

const MULTIPLES = [
  { key: "pe", label: "P/E" },
  { key: "evEbitda", label: "EV/EBITDA" },
  { key: "ps", label: "P/S" },
] as const;

/** Only positive multiples are meaningful (and used by the relative valuation). */
const show = (value: number | null | undefined) => (value != null && value > 0 ? formatMultiple(value) : "—");

/** `peers` is null while they are still being selected and priced. */
export default function PeerList({ peers }: { peers: PeerCompany[] | null }) {
  if (peers === null) {
    return (
      <section>
        <SectionHeading>Jämförelsebolag</SectionHeading>
        <Pending>AI väljer jämförbara bolag och hämtar deras multiplar…</Pending>
      </section>
    );
  }
  if (!peers.length) return null;
  const ordered = [...peers.filter((p) => p.resolved), ...peers.filter((p) => !p.resolved)];

  return (
    <section>
      <SectionHeading aside="Utvalda av AI, med marknadsdata från samma källor">Jämförelsebolag</SectionHeading>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[34rem] text-left text-sm">
          <thead>
            <tr className="border-b text-xs tracking-wide text-faint uppercase">
              <th scope="col" className="px-4 py-3 font-medium">
                Bolag
              </th>
              {MULTIPLES.map(({ label }) => (
                <th key={label} scope="col" className="px-4 py-3 text-right font-medium">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ordered.map((peer) => (
              <tr key={peer.ticker} className={`border-b align-top last:border-0 ${peer.resolved ? "" : "text-muted"}`}>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-medium">{peer.name}</span>
                    <span className="num text-xs text-faint">{peer.ticker}</span>
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted">{peer.rationale}</p>
                  {!peer.resolved && (
                    <p className="mt-1 text-xs text-faint">Används inte: {peer.unresolvedReason ?? "data saknas"}</p>
                  )}
                </td>
                {MULTIPLES.map(({ key }) => (
                  <td key={key} className="num px-4 py-3 text-right whitespace-nowrap">
                    {show(peer[key])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </section>
  );
}
