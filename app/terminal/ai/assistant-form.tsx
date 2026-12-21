"use client";

import { useActionState } from "react";
import Link from "next/link";
import { askAiAction, submitAiFeedback, type AiActionState } from "./actions";

const INITIAL_STATE: AiActionState = { result: null, error: null };

function formatPeriod(start: string | null, end: string | null): string | null {
  if (start && end) return `${start} to ${end}`;
  return end ?? start;
}

export function AssistantForm({ enabled, statusMessage, initialQuestion }: { enabled: boolean; statusMessage: string; initialQuestion?:string }) {
  const [state, action, pending] = useActionState(askAiAction, INITIAL_STATE);

  return (
    <>
      <form className="assistant" action={action} aria-describedby="assistant-status">
        <label htmlFor="assistant-q" className="sr-only">Ask a question</label>
        <textarea id="assistant-q" name="question" rows={3} defaultValue={initialQuestion} maxLength={2000} disabled={!enabled || pending} placeholder="Ask about an approved company filing or announcement…" required minLength={3} />
        <button type="submit" className="btn btn-primary" disabled={!enabled || pending}>{pending ? "Checking…" : "Ask"}</button>
      </form>
      <p id="assistant-status" className="muted" role="status">{statusMessage}</p>
      {state.error && <p className="notice notice-caution" role="alert">{state.error}</p>}
      {state.result && (
        <section className="ai-answer" aria-live="polite">
          <h3 className="subhead">{state.result.outcome === "provider_unavailable" ? "Evidence check" : state.result.outcome === "blocked" ? "Scope notice" : state.result.outcome === "abstained" ? "Not enough evidence" : "AI-generated explanation"}</h3>
          <p>{state.result.answer}</p>
          <p className="muted">Uncertainty: {state.result.uncertainty.replaceAll("_", " ")} · Evidence count: {state.result.citations.length}</p>
          {state.result.citations.length > 0 && (
            <ol className="ai-citations">
              {state.result.citations.map((citation) => {
                const period = formatPeriod(citation.periodStart, citation.periodEnd);
                return <li key={`${citation.evidenceType}:${citation.evidenceId}:${citation.page ?? "none"}`}>
                  <strong>{citation.title}</strong>
                  <span>{[period, citation.page ? `page ${citation.page}` : null, `verified ${new Date(citation.verifiedAt).toLocaleDateString()}`, `retrieved ${new Date(citation.retrievedAt).toLocaleString()}`, `licence active · AI processing allowed`].filter(Boolean).join(" · ")}</span>
                  {citation.sourceUri?.startsWith("https://") && <a href={citation.sourceUri} target="_blank" rel="noreferrer">Open source</a>}
                </li>;
              })}
            </ol>
          )}
          <small>Request reference: {state.result.runId}</small>
          <form action={submitAiFeedback} className="assistant-feedback">
            <input type="hidden" name="runId" value={state.result.runId} />
            <label htmlFor="ai-feedback-rating">Was this useful?</label>
            <select id="ai-feedback-rating" name="rating" defaultValue="helpful">
              <option value="helpful">Helpful</option><option value="not_helpful">Not helpful</option>
              <option value="incorrect_citation">Incorrect citation</option><option value="missing_evidence">Missing evidence</option>
            </select>
            <label htmlFor="ai-feedback-note">Optional note</label>
            <input id="ai-feedback-note" name="note" maxLength={1000} />
            <button type="submit" className="btn">Send feedback</button>
          </form>
          <p><Link href="/terminal/ai/events">Open the event-impact map</Link></p>
        </section>
      )}
    </>
  );
}
