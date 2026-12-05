import { NextResponse } from "next/server";
import { analyzeCompany } from "@/lib/analyze";
import { extractCompanyFinancials } from "@/lib/ai/extract";
import { errorMessage, NotValuableError } from "@/lib/errors";
import { buildManualFinancialData } from "@/lib/providers/manual";
import { MAX_FILE_MB, MAX_FILES } from "@/lib/uploadLimits";

export const dynamic = "force-dynamic";
/** Reading several long reports plus two more AI calls can take a minute or two. */
export const maxDuration = 120;

function badRequest(error: string) {
  return NextResponse.json({ error }, { status: 400 });
}

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  if (!form) return badRequest("Förfrågan måste skickas som formulärdata.");

  const files = form.getAll("files").filter((entry): entry is File => entry instanceof File);
  const companyName = String(form.get("companyName") ?? "").trim() || undefined;

  if (!files.length) return badRequest("Inga filer bifogades.");
  if (files.length > MAX_FILES) return badRequest(`Högst ${MAX_FILES} filer åt gången.`);
  for (const file of files) {
    if (file.size > MAX_FILE_MB * 1024 * 1024) return badRequest(`${file.name} är större än ${MAX_FILE_MB} MB.`);
    if (file.type && file.type !== "application/pdf") return badRequest(`${file.name} är inte en PDF.`);
  }

  try {
    const uploads = await Promise.all(
      files.map(async (file) => ({
        filename: file.name,
        buffer: Buffer.from(await file.arrayBuffer()),
        mimeType: "application/pdf",
      })),
    );
    const data = buildManualFinancialData(await extractCompanyFinancials(uploads), companyName);
    return NextResponse.json(await analyzeCompany(data));
  } catch (err) {
    const status = err instanceof NotValuableError ? 422 : 502;
    return NextResponse.json({ error: errorMessage(err, "Dokumenten kunde inte analyseras.") }, { status });
  }
}
