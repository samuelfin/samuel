import { isUnsupportedAdvice, safeCitationUrl } from "./policy";
import type { AiCitation, AiEvidence, AiGeneratedClaim } from "./types";

/**
 * Turn model claims into a cited answer, or null when any claim fails the
 * rules: every claim must be non-empty, cite only supplied evidence, and carry
 * no advice or prediction. One bad claim rejects the whole answer.
 */
export function composeCitedAnswer(claimsIn: AiGeneratedClaim[], evidence: AiEvidence[]): string | null {
  if (evidence.length === 0) return null;
  const evidenceIndex = new Map(evidence.map((item, index) => [item.evidence_id, index + 1]));
  const claims = claimsIn.slice(0, 20);
  const valid = claims.length > 0 && claims.every((claim) =>
    typeof claim.text === "string" && claim.text.trim().length > 0 && claim.text.length <= 1500
    && Array.isArray(claim.evidenceIds) && claim.evidenceIds.length > 0
    && claim.evidenceIds.every((id) => evidenceIndex.has(id))
    && !isUnsupportedAdvice(claim.text),
  );
  if (!valid) return null;
  const answer = claims.map((claim) => {
    const references = [...new Set(claim.evidenceIds)].map((id) => `[${evidenceIndex.get(id)}]`).join("");
    return `${claim.text.trim()} ${references}`;
  }).join("\n\n").slice(0, 8000);
  return answer.length > 0 ? answer : null;
}

export function asCitation(row: AiEvidence): AiCitation {
  return {
    evidenceType: row.evidence_type,
    evidenceId: row.evidence_id,
    observationId: row.observation_id ?? null,
    sourceRecordId: row.source_record_id,
    documentId: row.document_id,
    page: row.page,
    title: row.title,
    sourceUri: safeCitationUrl(row.source_uri),
    periodStart: row.period_start,
    periodEnd: row.period_end,
    retrievedAt: row.retrieved_at,
    licenceId: row.licence_id,
    licenceStatus: row.licence_status,
    licenceAllowsAiProcessing: row.licence_allows_ai_processing,
    verifiedAt: row.verified_at,
  };
}

/** Row shape for public.ai_citations. */
export function citationRow(runId: string, item: AiEvidence) {
  return {
    run_id: runId,
    evidence_type: item.evidence_type,
    evidence_id: item.evidence_id,
    observation_id: item.observation_id ?? null,
    source_record_id: item.source_record_id,
    document_id: item.document_id,
    page: item.page,
    period_start: item.period_start,
    period_end: item.period_end,
    source_title: item.title,
    source_uri: item.source_uri,
    retrieved_at: item.retrieved_at,
    licence_id: item.licence_id,
    licence_status: item.licence_status,
    licence_allows_ai_processing: item.licence_allows_ai_processing,
    verified_at: item.verified_at,
  };
}
