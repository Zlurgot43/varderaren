import type { ZodType } from "zod";
import { generateContent } from "@/lib/ai/client";

/** One entry in a Gemini request's `contents[].parts[]`: text, or inline binary data such as a PDF. */
export type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };

/**
 * Gemini's `responseSchema` is an OpenAPI-style subset with uppercase type
 * names (OBJECT, ARRAY, STRING, …). Each caller writes one next to the Zod
 * schema that validates the response.
 */
export type GeminiSchema = Record<string, unknown>;

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
}

/**
 * JSON-mode generation validated with Zod. If the response doesn't parse,
 * the request is repeated once with the validation error appended, which
 * the model reliably corrects. Everything, retries included, has to finish
 * within `timeoutMs`.
 */
export async function structuredGenerate<T>(params: {
  systemInstruction: string;
  parts: GeminiPart[];
  schema: GeminiSchema;
  zodSchema: ZodType<T>;
  timeoutMs: number;
  temperature?: number;
  maxOutputTokens?: number;
}): Promise<T> {
  const deadline = Date.now() + params.timeoutMs;
  const parts = [...params.parts];
  let lastError = "";

  for (let attempt = 0; attempt < 2 && Date.now() < deadline; attempt++) {
    if (attempt > 0) {
      parts.push({ text: `Förra svaret följde inte schemat (${lastError}). Svara igen med giltig JSON enligt schemat.` });
    }

    const response = await generateContent<GeminiResponse>(
      {
        system_instruction: { parts: [{ text: params.systemInstruction }] },
        contents: [{ role: "user", parts }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: params.schema,
          temperature: params.temperature ?? 0.4,
          maxOutputTokens: params.maxOutputTokens ?? 4000,
          // Extraction and short-form writing don't benefit from extended
          // reasoning; the low level cuts seconds of latency per call.
          thinkingConfig: { thinkingLevel: "LOW" },
        },
      },
      deadline - Date.now(),
    );

    if (response.promptFeedback?.blockReason) {
      throw new Error(`Gemini blockerade förfrågan (${response.promptFeedback.blockReason}).`);
    }
    const candidate = response.candidates?.[0];
    const raw = candidate?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    if (!raw) {
      lastError = `tomt svar, finishReason ${candidate?.finishReason ?? "okänd"}`;
      continue;
    }
    try {
      return params.zodSchema.parse(JSON.parse(raw));
    } catch (err) {
      lastError = err instanceof Error ? err.message.slice(0, 300) : "ogiltig JSON";
    }
  }

  throw new Error(`Gemini-svaret kunde inte tolkas: ${lastError}`);
}
