import { analysisEvents } from "@/lib/analyze";
import { extractCompanyFinancials } from "@/lib/ai/extract";
import { isDemoMode } from "@/lib/demo";
import { NotValuableError, errorMessage } from "@/lib/errors";
import { jsonError, ndjson, rateLimited } from "@/lib/http";
import { buildManualFinancialData } from "@/lib/providers/manual";
import { getAssumptions } from "@/lib/providers/rates";
import { MAX_FILE_MB, MAX_FILES } from "@/lib/uploadLimits";

export const dynamic = "force-dynamic";
/** Reading several long reports plus two more AI calls can take a minute or two. */
export const maxDuration = 120;

/** POST multipart PDFs → the same event stream as /api/analyze. */
export async function POST(request: Request) {
  if (isDemoMode()) return jsonError("Att läsa årsredovisningar kräver en Gemini-nyckel (GEMINI_API_KEY), se README.", 503);
  const limited = rateLimited(request, "upload", 10, 60 * 60 * 1000);
  if (limited) return limited;

  const form = await request.formData().catch(() => null);
  if (!form) return jsonError("Förfrågan måste skickas som formulärdata.", 400);

  const files = form.getAll("files").filter((entry): entry is File => entry instanceof File);
  const companyName = String(form.get("companyName") ?? "").trim() || undefined;

  if (!files.length) return jsonError("Inga filer bifogades.", 400);
  if (files.length > MAX_FILES) return jsonError(`Högst ${MAX_FILES} filer åt gången.`, 400);
  for (const file of files) {
    if (file.size > MAX_FILE_MB * 1024 * 1024) return jsonError(`${file.name} är större än ${MAX_FILE_MB} MB.`, 400);
    if (file.type && file.type !== "application/pdf") return jsonError(`${file.name} är inte en PDF.`, 400);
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
    return ndjson(analysisEvents({ data, assumptions: await getAssumptions(data.market) }));
  } catch (err) {
    return jsonError(errorMessage(err, "Dokumenten kunde inte analyseras."), err instanceof NotValuableError ? 422 : 502);
  }
}
