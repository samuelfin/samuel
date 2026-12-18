export type AiRequestKind = "company" | "person" | "prospectus" | "briefing" | "general";
export type AiRunOutcome = "answered" | "abstained" | "provider_unavailable" | "blocked";
export type AiUncertainty = "low" | "medium" | "high" | "insufficient_evidence";

export interface AiEvidence {
  evidence_type: "financial_statement" | "announcement" | "document" | "event" | "economic_observation";
  evidence_id: string;
  /** Set only for economic_observation evidence. */
  observation_id?: number | null;
  source_record_id: string;
  document_id: string | null;
  page: number | null;
  title: string;
  excerpt: string;
  source_uri: string | null;
  period_start: string | null;
  period_end: string | null;
  retrieved_at: string;
  licence_id: string;
  licence_status: "active";
  licence_allows_ai_processing: true;
  verified_at: string;
}

export interface AiCitation {
  evidenceType: AiEvidence["evidence_type"];
  evidenceId: string;
  observationId: number | null;
  sourceRecordId: string;
  documentId: string | null;
  page: number | null;
  title: string;
  sourceUri: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  retrievedAt: string;
  licenceId: string;
  licenceStatus: "active";
  licenceAllowsAiProcessing: true;
  verifiedAt: string;
}

export interface AiAnswer {
  runId: string;
  outcome: AiRunOutcome;
  answer: string;
  uncertainty: AiUncertainty;
  citations: AiCitation[];
}

export interface AiGenerateRequest {
  systemInstruction: string;
  question: string;
  evidence: AiEvidence[];
  requestKind: AiRequestKind;
}

export interface AiGeneratedClaim {
  text: string;
  evidenceIds: string[];
}

export interface AiModelAdapter {
  readonly providerId: string;
  readonly modelVersion: string;
  generate(request: AiGenerateRequest): Promise<{ claims: AiGeneratedClaim[]; uncertainty: AiUncertainty }>;
}
