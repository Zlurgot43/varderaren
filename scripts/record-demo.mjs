// Records the demo snapshots in src/demo/ from a running server with API keys:
//   npm run dev          (with .env.local)
//   npm run record-demo
import { writeFile } from "node:fs/promises";

const BASE_URL = process.env.RECORD_BASE_URL ?? "http://localhost:3000";
const TICKERS = ["VOLV-B.ST", "AAPL", "CAT"];

for (const ticker of TICKERS) {
  const res = await fetch(`${BASE_URL}/api/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ticker }),
  });
  if (!res.ok) throw new Error(`${ticker}: ${res.status} ${await res.text()}`);

  const events = (await res.text())
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
  const company = events.find((event) => event.type === "company");
  if (company.recordedAt) throw new Error("The server is in demo mode; start it with API keys to record.");

  const snapshot = {
    recordedAt: new Date().toISOString().slice(0, 10),
    data: company.data,
    assumptions: company.assumptions,
    peers: events.find((event) => event.type === "peers")?.peers ?? [],
    analysis: events.find((event) => event.type === "analysis")?.analysis ?? null,
  };
  await writeFile(new URL(`../src/demo/${ticker.toLowerCase()}.json`, import.meta.url), `${JSON.stringify(snapshot, null, 2)}\n`);
  console.log(`${ticker}: recorded${snapshot.analysis ? "" : " (without analysis)"}`);
}
