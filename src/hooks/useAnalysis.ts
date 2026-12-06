"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import type { AnalysisEvent, AnalysisText, CompanyAnalysis, PeerCompany } from "@/lib/types";

export interface AnalysisState {
  status: "idle" | "loading" | "streaming" | "done" | "error";
  /** Increases with every new analysis, so views can reset their own state. */
  runId: number;
  company: CompanyAnalysis | null;
  /** Null until the peer companies have arrived. */
  peers: PeerCompany[] | null;
  peersNote?: string;
  analysis: AnalysisText | null;
  analysisError?: string;
  error?: string;
}

type Action = { type: "start" } | { type: "event"; event: AnalysisEvent } | { type: "done" } | { type: "fail"; error: string };

const initialState: AnalysisState = { status: "idle", runId: 0, company: null, peers: null, analysis: null };

function reducer(state: AnalysisState, action: Action): AnalysisState {
  switch (action.type) {
    case "start":
      return { ...initialState, status: "loading", runId: state.runId + 1 };
    case "done":
      return { ...state, status: "done" };
    case "fail":
      // A failure after the company data arrived only costs the parts still missing.
      return state.company
        ? { ...state, status: "done", peers: state.peers ?? [], analysisError: state.analysis ? undefined : action.error }
        : { ...state, status: "error", error: action.error };
    case "event": {
      const { event } = action;
      switch (event.type) {
        case "company": {
          const { data, assumptions, cachedAt, recordedAt } = event;
          return { ...state, status: "streaming", company: { data, assumptions, cachedAt, recordedAt } };
        }
        case "peers":
          return { ...state, peers: event.peers, peersNote: event.note };
        case "analysis":
          return { ...state, analysis: event.analysis };
        case "analysisError":
          return { ...state, analysisError: event.error };
      }
    }
  }
}

/** Parses a newline-delimited JSON body as it streams in. */
async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<AnalysisEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline: number;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) yield JSON.parse(line) as AnalysisEvent;
    }
  }
  if (buffer.trim()) yield JSON.parse(buffer) as AnalysisEvent;
}

/**
 * Runs one analysis at a time: starting a new one cancels the previous
 * request, so a slow response can never overwrite a newer one.
 */
export function useAnalysis() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const inFlight = useRef<AbortController | null>(null);
  useEffect(() => () => inFlight.current?.abort(), []);

  const run = useCallback(async (request: (signal: AbortSignal) => Promise<Response>) => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    dispatch({ type: "start" });

    try {
      const res = await request(controller.signal);
      if (!res.ok || !res.body) {
        const json = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(json?.error ?? `Servern svarade ${res.status}.`);
      }
      for await (const event of readEvents(res.body)) {
        if (controller.signal.aborted) return;
        dispatch({ type: "event", event });
      }
      dispatch({ type: "done" });
    } catch (err) {
      if (controller.signal.aborted) return;
      dispatch({ type: "fail", error: err instanceof Error ? err.message : "Något gick fel." });
    }
  }, []);

  return { state, run };
}
