import { NextResponse } from "next/server";
import { errorMessage, NotValuableError } from "@/lib/errors";
import { allowRequest, clientId } from "@/lib/rateLimit";

/** Streams events as newline-delimited JSON, flushing each one as soon as it is ready. */
export function ndjson(events: AsyncIterable<unknown>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of events) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      } catch (err) {
        controller.enqueue(encoder.encode(`${JSON.stringify({ type: "analysisError", error: errorMessage(err) })}\n`));
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

/** 404 for a company that can't be valued (the message is for the user), 502 for upstream failures. */
export function failure(err: unknown, fallback: string) {
  return jsonError(errorMessage(err, fallback), err instanceof NotValuableError ? 404 : 502);
}

/** A 429 response if the client has used up its quota for this route, otherwise null. */
export function rateLimited(request: Request, route: string, limit: number, windowMs: number) {
  if (allowRequest(`${route}:${clientId(request)}`, limit, windowMs)) return null;
  return jsonError("För många förfrågningar på kort tid. Vänta en stund och försök igen.", 429);
}
