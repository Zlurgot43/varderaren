import Home from "@/components/Home";
import { DEMO_TICKERS, isDemoMode } from "@/lib/demo";

// Rendered per request so demo mode follows the server's actual configuration.
export const dynamic = "force-dynamic";

const EXAMPLES = ["VOLV-B.ST", "ERIC-B.ST", "AAPL", "MSFT", "CAT"];

export default async function Page({ searchParams }: PageProps<"/">) {
  const { ticker } = await searchParams;
  const demo = isDemoMode();
  return (
    <Home
      demo={demo}
      examples={demo ? DEMO_TICKERS : EXAMPLES}
      sharedTicker={typeof ticker === "string" ? ticker.slice(0, 20) : undefined}
    />
  );
}
